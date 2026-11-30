"""Stage 5: the pen. A stroke is a chain of smooth stretches, joined end to end only where the pen
turns back on itself. In each stretch a nib moves along a path: an ellipse whose half axes and
angle change smoothly as it goes. A broad-edge quill is a long thin ellipse held at a steady
angle; a pointed pen or a brush is a round one that grows with pressure. The path and the nib
are cubic B-splines on the same knots, so they have no jumps in their first or second
derivatives. What the pen paints is the ellipse swept along the path.

This stage draws the pen, and the stretches the fit starts from: a path fitted to each stroke of
the plan, and a round nib as wide as the stroke measured there.
"""

import json
import math
from dataclasses import asdict, dataclass

import numpy as np
from scipy.interpolate import BSpline, make_lsq_spline
from shapely import Polygon, unary_union
from shapely.geometry.base import BaseGeometry

from . import svg
from .model import Outline, Plan, Stroke
from .plan import turns_back
from .project import Project
from .report import Report
from .skeleton import Skeleton

FILE = "5-pen.json"
# the nib is never smaller than this many font units across either way
SMALLEST = 0.5
# a stretch starts with a control point of its path for about this many font units of its length
SPAN = 250
# the edges of what the nib paints are looked for at this many angles round it
ANGLES = 24
# the swept shape is drawn from the nib at this many places along a stretch
STEPS = 400
LEFT_COLOUR = "#1f6fff"
RIGHT_COLOUR = "#e08a00"
NIB_COLOUR = "#7a7a7a"


@dataclass(frozen=True)
class Stretch:
    """A smooth stretch of a stroke: cubic B-splines on shared knots, over a parameter from 0 to
    1, for the path, the two half axes of the nib, and the angle of its first axis, in
    radians."""

    name: str
    knots: list[float]
    path: list[tuple[float, float]]
    a: list[float]
    b: list[float]
    angle: list[float]

    def spline(self, values) -> BSpline:
        return BSpline(np.array(self.knots), np.array(values, float), 3)

    def length(self) -> float:
        path = self.spline(self.path)(np.linspace(0, 1, 2000))
        return float(np.linalg.norm(np.diff(path, axis=0), axis=1).sum())


@dataclass(frozen=True)
class Nib:
    """The pen at places along a stretch: where it is, its half axes and angle."""

    at: np.ndarray
    a: np.ndarray
    b: np.ndarray
    angle: np.ndarray


def nib(stretch: Stretch, u: np.ndarray) -> Nib:
    a, b, angle = (stretch.spline(v)(u) for v in (stretch.a, stretch.b, stretch.angle))
    return Nib(stretch.spline(stretch.path)(u), a, b, angle)


def outline_points(pen: Nib, theta: np.ndarray) -> np.ndarray:
    """The points of the nib at each place, at each angle theta round it."""
    x = pen.a[:, None] * np.cos(theta)[None, :]
    y = pen.b[:, None] * np.sin(theta)[None, :]
    c, s = np.cos(pen.angle)[:, None], np.sin(pen.angle)[:, None]
    return pen.at[:, None, :] + np.stack([c * x - s * y, s * x + c * y], -1)


def edges(knots, path, a, b, angle, u: np.ndarray):
    """The two edges of what the nib paints at the places u, left and right of the way it
    moves, and the nib's own outline at the two ends of the stretch, all as points.

    A point of the nib's outline is on the edge of the swept shape where it moves along the
    outline, not across it: its velocity, from the pen moving and the nib growing and turning,
    is square to the outline's normal there. Round the nib this happens at two angles, one each
    side of the way the pen goes."""
    splines = [BSpline(knots, c, 3) for c in (path, a, b, angle)]
    at, moving = splines[0](u), splines[0].derivative()(u)
    ha, hb, phi = (s(u) for s in splines[1:])
    da, db, dphi = (s.derivative()(u) for s in splines[1:])
    theta = np.linspace(0, 2 * math.pi, ANGLES, endpoint=False)
    cos, sin = np.cos(theta)[None, :], np.sin(theta)[None, :]
    c, s = np.cos(phi)[:, None], np.sin(phi)[:, None]

    def turned(x, y):
        return np.stack([c * x - s * y, s * x + c * y], -1)

    lx, ly = ha[:, None] * cos, hb[:, None] * sin
    point = at[:, None, :] + turned(lx, ly)
    tangent = turned(-ha[:, None] * sin, hb[:, None] * cos)
    velocity = (
        moving[:, None, :]
        + turned(da[:, None] * cos, db[:, None] * sin)
        + turned(-ly, lx) * dphi[:, None, None]
    )
    along = tangent[..., 1] * velocity[..., 0] - tangent[..., 0] * velocity[..., 1]
    following = np.roll(along, -1, axis=1)
    change = np.sign(along) != np.sign(following)
    share = np.where(change, along / np.where(along == following, 1, along - following), 0)
    roots = point + share[..., None] * (np.roll(point, -1, axis=1) - point)
    offset = roots - at[:, None, :]
    side = moving[:, None, 0] * offset[..., 1] - moving[:, None, 1] * offset[..., 0]
    left = np.where(change, side, -np.inf).argmax(axis=1)
    right = np.where(change, side, np.inf).argmin(axis=1)
    rows = np.arange(len(u))
    return roots[rows, left], roots[rows, right], point[0], point[-1]


def stretch_edges(stretch: Stretch, u: np.ndarray):
    """The edges of what the nib of a stretch paints at the places u, as edges() gives them."""
    a, b, angle = (np.array(v, float) for v in (stretch.a, stretch.b, stretch.angle))
    return edges(np.array(stretch.knots), np.array(stretch.path, float), a, b, angle, u)


def swept(stretch: Stretch, steps: int = STEPS, corners: int = 48) -> BaseGeometry:
    """What the nib paints, as the union of the nib at many places along the stretch."""
    pen = nib(stretch, np.linspace(0, 1, steps))
    rings = outline_points(pen, np.linspace(0, 2 * math.pi, corners, endpoint=False))
    return unary_union([Polygon(r).buffer(0) for r in rings])


def stretches_of(stroke: Stroke) -> list[np.ndarray]:
    """The points of a stroke in smooth stretches, split where the pen turns back on itself;
    the point where it turns belongs to both."""
    bounds, at = [0], 0
    for step, following in zip(stroke.steps, stroke.steps[1:], strict=False):
        at += abs(step.end - step.start) + 1
        if turns_back(step, following):
            bounds.append(at)
    bounds.append(len(stroke.points))
    points = np.array(stroke.points, float)
    return [points[a : b + 1] for a, b in zip(bounds, bounds[1:], strict=False)]


def clamped_knots(count: int) -> np.ndarray:
    """Knots for a clamped cubic B-spline with count control points, evenly spaced."""
    inner = np.linspace(0, 1, count - 2)
    return np.concatenate([[0, 0, 0], inner, [1, 1, 1]])


def starting(name: str, points: np.ndarray) -> Stretch:
    """A stretch through points of a stroke of the plan, with a round nib as wide as the stroke
    is there: a path fitted with a control point every SPAN font units or so."""
    steps = np.linalg.norm(np.diff(points[:, :2], axis=0), axis=1)
    along = np.concatenate([[0.0], np.cumsum(steps)])
    keep = np.concatenate([[True], steps > 1e-6])
    along, points = along[keep], points[keep]
    u = along / along[-1]
    count = max(4, round(along[-1] / SPAN) + 3)
    knots = clamped_knots(count)
    path = make_lsq_spline(u, points[:, :2], knots, 3).c
    radius = np.maximum(make_lsq_spline(u, points[:, 2] / 2, knots, 3).c, SMALLEST)
    return Stretch(
        name,
        knots.tolist(),
        [(float(x), float(y)) for x, y in path],
        radius.tolist(),
        radius.tolist(),
        [0.0] * count,
    )


def draw_stretch(drawing: svg.Picture, stretch: Stretch, fill: str, nibs: int = 0) -> None:
    """The swept shape in a see-through colour, its edges, the path dashed with its control
    points as rings, and the nib at a few places, in grey."""
    shape = swept(stretch)
    for polygon in getattr(shape, "geoms", [shape]):
        drawing.fill([polygon.exterior.coords, *(h.coords for h in polygon.interiors)], fill, 0.45)
    if nibs:
        pen = nib(stretch, np.linspace(0, 1, nibs))
        for ring in outline_points(pen, np.linspace(0, 2 * math.pi, 48)):
            drawing.line(ring, NIB_COLOUR, 0.3)
    left, right, _, _ = stretch_edges(stretch, np.linspace(0, 1, STEPS))
    drawing.line(left, LEFT_COLOUR, 0.6)
    drawing.line(right, RIGHT_COLOUR, 0.6)
    drawing.line(nib(stretch, np.linspace(0, 1, 200)).at, svg.TEXT, 0.4, dashed=True)
    for x, y in stretch.path:
        drawing.dot(x, y, svg.TEXT, 1.2, hollow=True)


def picture(outline: Outline, skeleton: Skeleton, strokes: list[list[Stretch]]) -> svg.Picture:
    drawing = svg.Picture(skeleton.frame.bounds(skeleton.ink.shape))
    drawing.ink(outline.path)
    for i, stretches in enumerate(strokes):
        for stretch in stretches:
            draw_stretch(drawing, stretch, svg.colour(i), nibs=12)
    drawing.path(outline.path, svg.TEXT, 0.6)
    return drawing


def run(project: Project) -> Report:
    plan = Plan.load(project)
    strokes = [[starting(s.name, p) for p in stretches_of(s)] for s in plan.strokes]
    data = [[asdict(s) for s in stretches] for stretches in strokes]
    (project.out / FILE).write_text(json.dumps(data, indent=1))
    picture(Outline.load(project), Skeleton.load(project), strokes).save(project.out / "5-pen.svg")
    count = sum(len(s) for s in strokes)
    controls = sum(len(s.path) for stretches in strokes for s in stretches)
    return Report(f"{count} stretches to start from, {controls} control points", [])
