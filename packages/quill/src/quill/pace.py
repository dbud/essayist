"""How fast the pen moves along its strokes. Its top speed at a place falls with the curvature of
the path, as a power of the radius of curvature r (the two-thirds power law of handwriting has
v proportional to r^(1/3); a larger power swings the speed more), and with the width of the
nib, so shades are slower than hairlines. Its speed changes at a bounded rate along the path,
and it is at rest at both ends of every stretch: where a stroke starts and ends, and where it
turns back on itself. Between strokes the pen pauses and moves through the air to the start of
the next one.

Speeds are in font units a millisecond, at a tempo of 1; the app scales time by its tempo.
"""

import math
from dataclasses import dataclass

import numpy as np

from .pen import Stretch

# top speed on a path flatter than FLAT, slowing as r^CURVE down to a radius of TIGHT
CRUISE = 26.0
FLAT = 1500.0
TIGHT = 10.0
CURVE = 0.5
# a nib this wide halves the top speed
SHADE = 80.0
# how fast the speed may change: a font unit a millisecond, each millisecond
ACCEL = 0.8
# the pen lifted between strokes: a pause, then a move at this speed to the next start
PAUSE = 30.0
AIR = 30.0
# speeds are worked out about this many font units apart, and times exported this far apart
STEP = 2.0
TABLE_STEP = 20.0


@dataclass(frozen=True)
class Paced:
    """A stretch with when the pen is where along it, in milliseconds since the writing began:
    at evenly spaced values of its parameter from 0 to 1, in between linearly."""

    stretch: Stretch
    time: np.ndarray

    @property
    def start(self) -> float:
        return float(self.time[0])

    @property
    def end(self) -> float:
        return float(self.time[-1])

    def at(self, u: np.ndarray) -> np.ndarray:
        return np.interp(u, np.linspace(0, 1, len(self.time)), self.time)


def top_speed(stretch: Stretch, u: np.ndarray) -> np.ndarray:
    path = stretch.spline(stretch.path)
    velocity, curve = path.derivative(1)(u), path.derivative(2)(u)
    turn = np.abs(velocity[:, 0] * curve[:, 1] - velocity[:, 1] * curve[:, 0])
    rate = np.linalg.norm(velocity, axis=1)
    radius = np.clip(rate**3 / np.maximum(turn, 1e-12), TIGHT, FLAT)
    width = stretch.spline(stretch.a)(u) + stretch.spline(stretch.b)(u)
    return CRUISE * (radius / FLAT) ** CURVE / (1 + width / SHADE)


def speeds(top: np.ndarray, steps: np.ndarray) -> np.ndarray:
    """The speed at each sample: at most the top speed, from rest at the first sample to rest
    at the last, changing by no more than ACCEL over each step and back."""
    v = top.copy()
    v[0] = v[-1] = 0.0
    for i in range(1, len(v)):
        v[i] = min(v[i], math.sqrt(v[i - 1] ** 2 + 2 * ACCEL * steps[i - 1]))
    for i in range(len(v) - 2, -1, -1):
        v[i] = min(v[i], math.sqrt(v[i + 1] ** 2 + 2 * ACCEL * steps[i]))
    return v


def paced(stretch: Stretch, start: float) -> Paced:
    count = max(16, math.ceil(stretch.length() / STEP))
    u = np.linspace(0, 1, count + 1)
    at = stretch.spline(stretch.path)(u)
    steps = np.linalg.norm(np.diff(at, axis=0), axis=1)
    v = speeds(top_speed(stretch, u), steps)
    mean = np.maximum((v[:-1] + v[1:]) / 2, 1e-6)
    times = start + np.concatenate([[0.0], np.cumsum(steps / mean)])
    table = np.linspace(0, 1, max(2, math.ceil(stretch.length() / TABLE_STEP)) + 1)
    return Paced(stretch, np.interp(table, u, times))


def air_time(ending: Stretch, starting: Stretch) -> float:
    """From the end of a stroke to the start of the next: the pause and the move through the
    air."""
    gap = np.subtract(starting.path[0], ending.path[-1])
    return PAUSE + float(np.linalg.norm(gap)) / AIR


def paced_strokes(strokes: list[list[Stretch]]) -> list[list[Paced]]:
    found, at = [], 0.0
    for k, stretches in enumerate(strokes):
        if k > 0:
            at += air_time(strokes[k - 1][-1], stretches[0])
        stroke = []
        for stretch in stretches:
            stroke.append(paced(stretch, at))
            at = stroke[-1].end
        found.append(stroke)
    return found


def speed_along(paced: Paced, u: np.ndarray) -> np.ndarray:
    """The speed of the pen between neighbouring places along a paced stretch."""
    at = paced.stretch.spline(paced.stretch.path)(u)
    steps = np.linalg.norm(np.diff(at, axis=0), axis=1)
    return steps / np.maximum(np.diff(paced.at(u)), 1e-9)
