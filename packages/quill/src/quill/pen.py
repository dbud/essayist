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
# the ten values at a place along a stretch that its edges depend on: where the pen is, the
# half axes and the angle of the nib, and how fast each of them changes along the stretch
QUANTITIES = ("x", "y", "a", "b", "angle", "dx", "dy", "da", "db", "dangle")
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
    values = [s(u) for s in splines]
    rates = [s.derivative()(u) for s in splines]
    left, right, nib = edges_of(values, rates)
    return left, right, nib[0], nib[-1]


def edges_of(values, rates):
    """The two edges of what the nib paints, from the path, the half axes and the angle at some
    places, and how fast each of them changes there; and the nib's outline at each place."""
    left, right, point, _ = found_edges(values, rates, False)
    return left, right, point


def edges_and_moves(values, rates):
    """The edges as edges_of() gives them, and how each edge point and each point of the nib's
    outline moves with the ten values at its place, in the order QUANTITIES names them: the edge
    point is where the outline of the nib turns from moving out of the swept shape to moving
    into it, found between two of the angles round the nib, and how it moves follows from
    that."""
    left, right, point, moves = found_edges(values, rates, True)
    assert moves is not None
    return left, right, point, *moves


def found_edges(values, rates, moves: bool):
    """The edges, the nib's outline, and with moves how they move; see edges_and_moves()."""
    at, ha, hb, phi = values
    moving, da, db, dphi = rates
    theta = np.linspace(0, 2 * math.pi, ANGLES, endpoint=False)
    cos, sin = np.cos(theta)[None, :], np.sin(theta)[None, :]
    c, s = np.cos(phi)[:, None], np.sin(phi)[:, None]

    def turned(x, y):
        return np.stack([c * x - s * y, s * x + c * y], -1)

    def quarter(v):
        """Turned a quarter turn, as turning by the angle changes a turned vector."""
        return np.stack([-v[..., 1], v[..., 0]], -1)

    def cross(a, b):
        return a[..., 1] * b[..., 0] - a[..., 0] * b[..., 1]

    lx, ly = ha[:, None] * cos, hb[:, None] * sin
    spoke = turned(lx, ly)
    point = at[:, None, :] + spoke
    tangent = turned(-ha[:, None] * sin, hb[:, None] * cos)
    spin = turned(-ly, lx)
    growth = turned(da[:, None] * cos, db[:, None] * sin)
    velocity = moving[:, None, :] + growth + spin * dphi[:, None, None]
    along = cross(tangent, velocity)
    following = np.roll(along, -1, axis=1)
    change = np.sign(along) != np.sign(following)
    share = np.where(change, along / np.where(along == following, 1, along - following), 0)
    ahead = np.roll(point, -1, axis=1)
    roots = point + share[..., None] * (ahead - point)
    offset = roots - at[:, None, :]
    side = moving[:, None, 0] * offset[..., 1] - moving[:, None, 1] * offset[..., 0]
    left = np.where(change, side, -np.inf).argmax(axis=1)
    right = np.where(change, side, np.inf).argmin(axis=1)
    rows = np.arange(len(at))
    if not moves:
        return roots[rows, left], roots[rows, right], point, None

    # how the nib's outline points move with each value, and the measure whose sign change
    # finds the edge
    zero, one = np.zeros_like(lx), np.ones_like(lx)
    shape = (*lx.shape, 2, len(QUANTITIES))
    point_moves = np.zeros(shape)
    point_moves[..., 0, 0] = one
    point_moves[..., 1, 1] = one
    point_moves[..., :, 2] = turned(cos + zero, zero)
    point_moves[..., :, 3] = turned(zero, sin + zero)
    point_moves[..., :, 4] = quarter(spoke)
    turning = dphi[:, None, None]
    along_moves = np.zeros((*lx.shape, len(QUANTITIES)))
    along_moves[..., 2] = cross(turned(-sin + zero, zero), velocity) + cross(
        tangent, turned(zero, cos + zero) * turning
    )
    along_moves[..., 3] = cross(turned(zero, cos + zero), velocity) + cross(
        tangent, turned(-sin + zero, zero) * turning
    )
    along_moves[..., 4] = cross(quarter(tangent), velocity) + cross(
        tangent, quarter(growth + spin * turning)
    )
    along_moves[..., 5] = tangent[..., 1]
    along_moves[..., 6] = -tangent[..., 0]
    along_moves[..., 7] = cross(tangent, turned(cos + zero, zero))
    along_moves[..., 8] = cross(tangent, turned(zero, sin + zero))
    along_moves[..., 9] = cross(tangent, spin)

    def root_moves(index):
        after = (index + 1) % ANGLES
        f, g = along[rows, index], following[rows, index]
        df, dg = along_moves[rows, index], along_moves[rows, after]
        part = share[rows, index][:, None, None]
        moved = (1 - part) * point_moves[rows, index] + part * point_moves[rows, after]
        slide = (f[:, None] * dg - g[:, None] * df) / np.where(f == g, 1, f - g)[:, None] ** 2
        return moved + (ahead[rows, index] - point[rows, index])[:, :, None] * slide[:, None, :]

    return (
        roots[rows, left],
        roots[rows, right],
        point,
        (root_moves(left), root_moves(right), point_moves),
    )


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
    count = max(4, round(along[-1] / SPAN) + 3)
    # a short stroke, as the dot of an i, may have fewer points than its spline has controls:
    # it is resampled along its length to several points for each control
    u = np.linspace(0, 1, max(len(points), 4 * count))
    points = np.column_stack([np.interp(u, along / along[-1], points[:, k]) for k in range(3)])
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
