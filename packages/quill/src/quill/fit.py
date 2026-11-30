"""Stage 6: the pen fitted to the letters. The stretches of every stroke start as stage 5 draws
them; the fit moves the control points of their paths and nibs until the nib swept along every
stroke paints the letters: every point of the outline lies on the edge of some stretch, and no
edge leaves the ink. A weak pull towards gently bending paths and steadily changing nibs
settles what the outline leaves open. Where a stretch still misses by more than a tolerance,
a knot is added to it there, and the fit runs again.
"""

import json
import math
from dataclasses import asdict, dataclass
from typing import Any, cast

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy.interpolate import BSpline
from scipy.optimize import least_squares
from scipy.sparse import csr_matrix, vstack
from scipy.spatial import KDTree
from shapely import unary_union
from shapely.geometry.base import BaseGeometry

from . import svg
from .model import Outline, Plan
from .outline import filled, flattened
from .pen import (
    ANGLES,
    Stretch,
    draw_stretch,
    edges_and_moves,
    edges_of,
    starting,
    stretch_edges,
    stretches_of,
    swept,
)
from .project import Project
from .report import Report
from .skeleton import Frame, Skeleton, as_mask

FILE = "6-fit.json"
# the outline is checked at points this many font units apart
OUTLINE_STEP = 12.0
# the edges of each stretch are checked at places this many font units apart along it, closer
# than the points of the outline, so a matching edge passes close to each of them
SAMPLE_STEP = 6.0
# how much a bend in a path, or a change in the nib, counts against a font unit of miss: the
# second derivatives along the stretch are checked every BEND_STEP font units
BEND_STEP = 40.0
PATH_BEND = 30.0
NIB_BEND = 200.0
ANGLE_BEND = 200.0
# how much the ends of two stretches joined at a turn count against being apart
JOIN = 10.0
# how far each kind of value naturally moves, so the fit steps them alike: font units for the
# path, the log of the half axes, so about a tenth of their size, and radians
PATH_SCALE = 10.0
NIB_SCALE = 0.1
ANGLE_SCALE = 0.1
# the fit of a round stops after this many tries of the strokes, or once a try improves the
# fit by less than this share
TRIES = 30
SETTLED = 1e-2
# a span of a stretch that misses the letters by more than this many font units gets a knot in
# its middle, and the fit runs again, at most this many rounds; no span gets shorter than
# SHORTEST_SPAN font units
TOLERANCE = 2.0
ROUNDS = 4
SHORTEST_SPAN = 20.0
ADDED_COLOUR = "#00b8d4"
SHORT_COLOUR = (150, 150, 150, 255)
SPILLED_COLOUR = (220, 0, 200, 255)
MISS_COLOUR = "#d81b9a"
SPILL_COLOUR = "#1f6fff"
# misses smaller than this many font units are not drawn
SHOWN = 0.5


@dataclass(frozen=True)
class Fitted:
    name: str
    stretches: list[Stretch]
    # where along each stretch the fit added a knot, to follow the letter more closely there
    added: list[list[float]]


class Layout:
    """Where the controls of each stretch sit in the flat vector the fit moves: the path's x and
    y, the logs of the half axes, so they stay positive, and the angle."""

    def __init__(self, stretches: list[Stretch]):
        self.sizes = [len(s.path) for s in stretches]
        self.starts = np.cumsum([0, *[5 * n for n in self.sizes]])

    def pack(self, stretches: list[Stretch]) -> np.ndarray:
        parts = []
        for s in stretches:
            path = np.array(s.path, float)
            parts += [path[:, 0], path[:, 1], np.log(s.a), np.log(s.b), np.array(s.angle)]
        return np.concatenate(parts)

    def unpack(
        self, x: np.ndarray, k: int
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        n, at = self.sizes[k], self.starts[k]
        block = x[at : at + 5 * n].reshape(5, n)
        return np.stack([block[0], block[1]], -1), np.exp(block[2]), np.exp(block[3]), block[4]

    def scales(self) -> np.ndarray:
        """How far each kind of value naturally moves: the fit steps them in proportion."""
        found = []
        for n in self.sizes:
            found += [
                np.full(2 * n, PATH_SCALE),
                np.full(2 * n, NIB_SCALE),
                np.full(n, ANGLE_SCALE),
            ]
        return np.concatenate(found)

    def columns(self, k: int, controls) -> list[int]:
        """Where the given controls of stretch k sit, all five values of each."""
        n, at = self.sizes[k], self.starts[k]
        return [int(at + r * n + j) for j in controls for r in range(5)]


def places_along(length: float) -> np.ndarray:
    """Places along a stretch as long as length, from 0 to 1, about SAMPLE_STEP apart."""
    return np.linspace(0, 1, max(16, math.ceil(length / SAMPLE_STEP)))


def owners_of(places: list[np.ndarray]) -> list[tuple[int, float]]:
    """For each point edges() gives for every stretch, in order: the stretch, and the place
    along it, its left and right edges, then the nib at its two ends."""
    found: list[tuple[int, float]] = []
    for k, u in enumerate(places):
        found += [(k, float(v)) for v in u] * 2 + [(k, 0.0)] * ANGLES + [(k, 1.0)] * ANGLES
    return found


def outline_points(outline: Outline) -> np.ndarray:
    rings = [np.array(r) for c in outline.contours for r in flattened(c.d, OUTLINE_STEP)]
    return np.concatenate(rings)


class Ink:
    """The letters, for telling how far points are outside them, measured to the outline
    itself: nothing inside."""

    def __init__(self, outline: Outline):
        self.shape = filled(outline)
        shapely.prepare(self.shape)
        rings = [np.array(r) for c in outline.contours for r in flattened(c.d, 1.0)]
        self.rim = np.concatenate(rings)
        self.nearest = KDTree(self.rim)

    def __call__(self, points: np.ndarray) -> np.ndarray:
        return self.pulls(points)[0]

    def pulls(self, points: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """How far each point is outside, and the way that grows: away from the nearest point
        of the outline."""
        inside = shapely.contains_xy(self.shape, points[:, 0], points[:, 1])
        far, index = self.nearest.query(points)
        far = np.where(inside, 0.0, np.asarray(far))
        away = points - self.rim[np.asarray(index)]
        way = np.where(far[:, None] > 0, away / np.maximum(far, 1e-12)[:, None], 0.0)
        return far, way


def outside_distance(outline: Outline) -> Ink:
    return Ink(outline)


@dataclass(frozen=True)
class Closest:
    """For each point of the outline, the nearest line between edge points: how far it is, the
    point at its start and the point at its end, the same where the nearest is a point alone,
    and how far along the line the nearest point of it is, from 0 to 1."""

    distance: np.ndarray
    start: np.ndarray
    end: np.ndarray
    share: np.ndarray


def closest(found: list[np.ndarray], target: np.ndarray, count: int = 8) -> Closest:
    """The lines between each of the count edge points nearest each point of the outline and
    their neighbours on the same edge, and the nearest of them."""
    drawn = np.concatenate(found)
    line = np.concatenate([np.full(len(f), k) for k, f in enumerate(found)])
    near = np.asarray(KDTree(drawn).query(target, k=count)[1])
    each_start, each_end, each_share = [near], [near], [np.zeros(near.shape)]
    each_gap = [np.linalg.norm(drawn[near] - target[:, None, :], axis=2)]
    for step in (-1, 1):
        other = np.clip(near + step, 0, len(drawn) - 1)
        same = line[other] == line[near]
        a, b = drawn[near], drawn[other]
        ab = b - a
        offset = target[:, None, :] - a
        share = np.clip((offset * ab).sum(2) / np.maximum((ab * ab).sum(2), 1e-12), 0, 1)
        gap = np.linalg.norm(a + share[..., None] * ab - target[:, None, :], axis=2)
        each_start.append(near)
        each_end.append(other)
        each_share.append(share)
        each_gap.append(np.where(same, gap, np.inf))
    gaps, starts, ends, shares = (
        np.concatenate(v, axis=1) for v in (each_gap, each_start, each_end, each_share)
    )
    best = gaps.argmin(axis=1)
    rows = np.arange(len(target))
    return Closest(gaps[rows, best], starts[rows, best], ends[rows, best], shares[rows, best])


def missed_by(found: list[np.ndarray], target: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """How far each point of the outline is from the nearest edge, measured to the lines
    between the points of each edge, not just to the points; and the nearest of those points."""
    near = closest(found, target)
    return near.distance, np.where(near.share > 0.5, near.end, near.start)


def with_knot(stretch: Stretch, at: float) -> Stretch:
    """The same stretch with a knot inserted at at, and a control more: Boehm's insertion, which
    leaves the curve and the nib as they were, but lets the fit change them more finely there."""
    t = np.array(stretch.knots)
    k = int(np.searchsorted(t, at, side="right") - 1)
    columns = [
        np.array(stretch.path, float),
        *(np.array(v, float)[:, None] for v in (stretch.a, stretch.b, stretch.angle)),
    ]
    moved = []
    for c in columns:
        new = []
        for i in range(len(c) + 1):
            if i <= k - 3:
                new.append(c[i])
            elif i <= k:
                share = (at - t[i]) / (t[i + 3] - t[i])
                new.append((1 - share) * c[i - 1] + share * c[i])
            else:
                new.append(c[i - 1])
        moved.append(np.array(new))
    path, a, b, angle = moved
    return Stretch(
        stretch.name,
        sorted([*stretch.knots, at]),
        [tuple(p) for p in path.tolist()],
        a[:, 0].tolist(),
        b[:, 0].tolist(),
        angle[:, 0].tolist(),
    )


def basis(knots: np.ndarray, count: int, u: np.ndarray, order: int = 0) -> np.ndarray:
    """The cubic B-spline basis on the knots, or its derivative of the given order, at the
    places u: a row for each place and a column for each of the count controls, so the values of
    a spline there are this matrix times its controls."""
    spline = BSpline(knots, np.eye(count), 3)
    return np.asarray((spline.derivative(order) if order else spline)(u))


class Problem:
    """The fit as least squares: the residuals of the stretches, and how they change with each
    control. The knots stay put while it runs, so the values of a stretch's splines at its
    places are fixed matrices times its controls; how the edge points move with those values
    follows from how they are found, so the change is worked out exactly, not by trying."""

    def __init__(self, stretches, places, joins, target, ink: Ink):
        self.layout = Layout(stretches)
        self.places, self.joins, self.target, self.ink = places, joins, target, ink
        self.lengths = [len(u) * SAMPLE_STEP for u in places]
        self.bends = [np.linspace(0, 1, max(8, round(n / BEND_STEP))) for n in self.lengths]
        self.knots = [np.array(s.knots) for s in stretches]
        sizes = self.layout.sizes
        self.at = [basis(t, n, u) for t, n, u in zip(self.knots, sizes, places, strict=True)]
        self.rate = [basis(t, n, u, 1) for t, n, u in zip(self.knots, sizes, places, strict=True)]
        self.curve = [
            basis(t, n, u, 2) for t, n, u in zip(self.knots, sizes, self.bends, strict=True)
        ]
        drawn = [2 * len(u) + 2 * ANGLES for u in places]
        self.drawn_at = np.cumsum([0, *drawn])
        joined = len(target) + self.drawn_at[-1]
        self.smooth_at = joined + 2 * len(joins) + np.cumsum([0, *[5 * len(u) for u in self.bends]])
        self.weights = [
            np.array([PATH_BEND, PATH_BEND, NIB_BEND, NIB_BEND, ANGLE_BEND])
            * math.sqrt(length / len(u))
            / length**2
            for length, u in zip(self.lengths, self.bends, strict=True)
        ]

    def controls(self, x: np.ndarray, k: int) -> np.ndarray:
        """The controls of stretch k as columns: x, y, a, b and the angle."""
        path, a, b, angle = self.layout.unpack(x, k)
        return np.column_stack([path, a, b, angle])

    def quantities(self, controls: np.ndarray, k: int):
        values = self.at[k] @ controls
        rates = self.rate[k] @ controls

        def split(v):
            return v[:, :2], v[:, 2], v[:, 3], v[:, 4]

        return split(values), split(rates)

    def found(self, x: np.ndarray) -> list[np.ndarray]:
        found = []
        for k in range(len(self.places)):
            left, right, nib = edges_of(*self.quantities(self.controls(x, k), k))
            found += [left, right, nib[0], nib[-1]]
        return found

    def bending(self, controls: np.ndarray, k: int) -> np.ndarray:
        """The second derivatives along the stretch at its checks, weighed: x and y of each
        check one after another, then a, b and the angle."""
        second = (self.curve[k] @ controls) * self.weights[k]
        return np.concatenate([second[:, :2].ravel(), second[:, 2], second[:, 3], second[:, 4]])

    def residuals(self, x: np.ndarray) -> np.ndarray:
        found = self.found(x)
        controls = [self.controls(x, k) for k in range(len(self.places))]
        joined = [JOIN * (controls[a][-1, :2] - controls[b][0, :2]) for a, b in self.joins]
        smooth = [self.bending(c, k) for k, c in enumerate(controls)]
        missed = closest(found, self.target).distance
        return np.concatenate([missed, self.ink(np.concatenate(found)), *joined, *smooth])

    def point_moves(self, x: np.ndarray) -> tuple[list[np.ndarray], csr_matrix]:
        """The edge points, and how they move with every value the fit moves: a row for the x
        and one for the y of each edge point, a column for each value."""
        found, rows, columns, values = [], [], [], []
        for k in range(len(self.places)):
            controls = self.controls(x, k)
            n, count = self.layout.sizes[k], len(self.places[k])
            left, right, nib, left_moves, right_moves, nib_moves = edges_and_moves(
                *self.quantities(controls, k)
            )
            found += [left, right, nib[0], nib[-1]]
            # a value of a control moves its quantity by the basis there, and its rate of change
            # by the basis's slope; the half axes are fitted as logs, so in proportion to size
            drawn = self.drawn_at[k]
            for r in range(5):
                scale = controls[:, r] if r in (2, 3) else np.ones(n)
                columns_r = np.array(self.layout.columns(k, range(n)))[r::5]
                at, rate = self.at[k] * scale, self.rate[k] * scale
                for moves, first in ((left_moves, drawn), (right_moves, drawn + count)):
                    for d in range(2):
                        change = moves[:, d, r, None] * at + moves[:, d, r + 5, None] * rate
                        p, j = np.nonzero(change)
                        rows.append(2 * (first + p) + d)
                        columns.append(columns_r[j])
                        values.append(change[p, j])
                for place, first in (
                    (0, drawn + 2 * count),
                    (count - 1, drawn + 2 * count + ANGLES),
                ):
                    for d in range(2):
                        change = nib_moves[place, :, d, r, None] * at[place][None, :]
                        a, j = np.nonzero(change)
                        rows.append(2 * (first + a) + d)
                        columns.append(columns_r[j])
                        values.append(change[a, j])
        shape = (2 * self.drawn_at[-1], len(x))
        moves = csr_matrix(
            (np.concatenate(values), (np.concatenate(rows), np.concatenate(columns))), shape
        )
        return found, moves

    def jacobian(self, x: np.ndarray) -> csr_matrix:
        """How each residual changes with each value: the misses and the edge points outside the
        ink through how the edge points move; the bending and the joins in proportion to the
        controls."""
        found, moves = self.point_moves(x)
        drawn = np.concatenate(found)
        count = len(drawn)
        near = closest(found, self.target)
        meeting = drawn[near.start] + near.share[:, None] * (drawn[near.end] - drawn[near.start])
        way = (meeting - self.target) / np.maximum(near.distance, 1e-12)[:, None]
        way[near.distance == 0] = 0
        targets = np.arange(len(self.target))
        rows = np.concatenate([targets] * 4)
        columns = np.concatenate(
            [2 * near.start, 2 * near.start + 1, 2 * near.end, 2 * near.end + 1]
        )
        values = np.concatenate(
            [
                (1 - near.share) * way[:, 0],
                (1 - near.share) * way[:, 1],
                near.share * way[:, 0],
                near.share * way[:, 1],
            ]
        )
        missed = csr_matrix((values, (rows, columns)), (len(self.target), 2 * count)) @ moves
        _, pull = self.ink.pulls(drawn)
        each = np.arange(count)
        spill = csr_matrix(
            (pull.ravel(), (np.repeat(each, 2), np.stack([2 * each, 2 * each + 1], 1).ravel())),
            (count, 2 * count),
        )
        spilled = spill @ moves
        exact = self.exact(x)
        return csr_matrix(vstack([missed, spilled, exact]))

    def exact(self, x: np.ndarray) -> csr_matrix:
        """How the joins and the bending change with each value: in proportion to the controls."""
        rows, columns, values = [], [], []
        for index, (a, b) in enumerate(self.joins):
            for d in range(2):
                rows += [2 * index + d] * 2
                columns += [
                    self.layout.columns(a, [self.layout.sizes[a] - 1])[d],
                    self.layout.columns(b, [0])[d],
                ]
                values += [JOIN, -JOIN]
        joined = 2 * len(self.joins)
        for k in range(len(self.places)):
            controls = self.controls(x, k)
            n, m = self.layout.sizes[k], len(self.bends[k])
            start = self.smooth_at[k] - self.smooth_at[0] + joined
            for r in range(5):
                scale = controls[:, r] if r in (2, 3) else np.ones(n)
                change = self.curve[k] * scale * self.weights[k][r]
                p, j = np.nonzero(change)
                rows += list(start + (2 * p + r if r < 2 else r * m + p))
                columns += list(np.array(self.layout.columns(k, range(n)))[r::5][j])
                values += list(change[p, j])
        size = joined + self.smooth_at[-1] - self.smooth_at[0]
        return csr_matrix((values, (rows, columns)), (size, self.layout.starts[-1]))


def solve(stretches, places, joins, target, outside) -> tuple[list[Stretch], list]:
    """The stretches moved to fit the letters, and how far each outline point and each edge
    point is off at the end, with the stretch and the place along it that it belongs to."""
    problem = Problem(stretches, places, joins, target, outside)
    result = least_squares(
        problem.residuals,
        problem.layout.pack(stretches),
        jac=cast(Any, problem.jacobian),
        max_nfev=TRIES,
        ftol=SETTLED,
        x_scale=problem.layout.scales(),
        method="trf",
        tr_solver="lsmr",
    )
    moved = []
    for k, s in enumerate(stretches):
        path, a, b, angle = problem.layout.unpack(result.x, k)
        points = [tuple(p) for p in path.tolist()]
        moved.append(Stretch(s.name, s.knots, points, a.tolist(), b.tolist(), angle.tolist()))
    owners = owners_of(places)
    found = problem.found(result.x)
    missed, nearest = missed_by(found, target)
    pairs = zip(np.asarray(nearest).tolist(), np.asarray(missed).tolist(), strict=True)
    off = [(owners[i], d) for i, d in pairs]
    off += [
        (owner, float(d)) for owner, d in zip(owners, outside(np.concatenate(found)), strict=True)
    ]
    return moved, off


def busy_spans(stretches: list[Stretch], off: list) -> list[tuple[int, float]]:
    """Where to add a knot: the middle of each span that misses the letters by more than the
    tolerance somewhere, unless the span is already shorter than SHORTEST_SPAN."""
    worst: dict[tuple[int, int], float] = {}
    for (k, u), distance in off:
        t = np.array(stretches[k].knots)
        span = int(np.clip(np.searchsorted(t, u, side="right") - 1, 3, len(t) - 5))
        worst[(k, span)] = max(worst.get((k, span), 0.0), distance)
    found = []
    for (k, span), distance in worst.items():
        if distance <= TOLERANCE:
            continue
        stretch = stretches[k]
        t = stretch.knots
        path = stretch.spline(stretch.path)(np.linspace(t[span], t[span + 1], 9))
        if float(np.linalg.norm(np.diff(path, axis=0), axis=1).sum()) > SHORTEST_SPAN:
            found.append((k, (t[span] + t[span + 1]) / 2))
    return found


def fitted(plan: Plan, outline: Outline) -> tuple[list[Fitted], dict]:
    groups, stretches, joins, places = [], [], [], []
    for stroke in plan.strokes:
        parts = stretches_of(stroke)
        first = len(stretches)
        stretches += [starting(stroke.name, p) for p in parts]
        places += [
            places_along(float(np.linalg.norm(np.diff(p[:, :2], axis=0), axis=1).sum()))
            for p in parts
        ]
        joins += [(k, k + 1) for k in range(first, len(stretches) - 1)]
        groups.append((stroke.name, first, len(stretches)))
    target = outline_points(outline)
    outside = outside_distance(outline)
    added: list[list[float]] = [[] for _ in stretches]
    stretches, off = solve(stretches, places, joins, target, outside)
    for _ in range(ROUNDS - 1):
        spans = busy_spans(stretches, off)
        if not spans:
            break
        for k, at in sorted(spans, key=lambda s: -s[1]):
            stretches[k] = with_knot(stretches[k], at)
            added[k].append(at)
        stretches, off = solve(stretches, places, joins, target, outside)
    distances = np.array([d for _, d in off])
    report = {
        "worst": float(distances.max()),
        "typical": float(np.sqrt(np.mean(distances**2))),
        "controls": sum(len(s.path) for s in stretches),
        "added": sum(len(a) for a in added),
    }
    return [Fitted(name, stretches[a:b], added[a:b]) for name, a, b in groups], report


def raster(shape: BaseGeometry, frame: Frame, size: tuple[int, ...]) -> np.ndarray:
    """The pixels a shape covers."""
    height, width = size
    image = Image.new("1", (width, height))
    pen = ImageDraw.Draw(image)

    def pixels(ring) -> list[tuple[float, float]]:
        return [((x - frame.x) * frame.scale, (y - frame.y) * frame.scale) for x, y in ring.coords]

    for polygon in getattr(shape, "geoms", [shape]):
        if polygon.is_empty:
            continue
        pen.polygon(pixels(polygon.exterior), fill=1)
        for hole in polygon.interiors:
            pen.polygon(pixels(hole), fill=0)
    return as_mask(image)


def picture(outline: Outline, skeleton: Skeleton, strokes: list[Fitted]) -> svg.Picture:
    drawing = svg.Picture(skeleton.frame.bounds(skeleton.ink.shape))
    drawing.ink(outline.path)
    for i, stroke in enumerate(strokes):
        for stretch, added in zip(stroke.stretches, stroke.added, strict=True):
            draw_stretch(drawing, stretch, svg.colour(i), nibs=16)
            for x, y in stretch.spline(stretch.path)(np.array(added, float)):
                drawing.dot(float(x), float(y), ADDED_COLOUR, 2)
    shape = unary_union([swept(s) for stroke in strokes for s in stroke.stretches])
    painted = raster(shape, skeleton.frame, skeleton.ink.shape)
    pixels = np.zeros((*skeleton.ink.shape, 4), np.uint8)
    pixels[skeleton.ink & ~painted] = SHORT_COLOUR
    pixels[painted & ~skeleton.ink] = SPILLED_COLOUR
    drawing.image(Image.fromarray(pixels), skeleton.frame.bounds(skeleton.ink.shape))
    drawing.path(outline.path, svg.TEXT, 0.6)
    return drawing


def misses_picture(outline: Outline, skeleton: Skeleton, strokes: list[Fitted]) -> svg.Picture:
    """Where the fit is off: each point of the outline further than SHOWN from the edge of every
    stretch, in magenta, and each point of an edge outside the ink, in blue, a dot as large as
    it is off."""
    found = []
    for stroke in strokes:
        for stretch in stroke.stretches:
            found += list(stretch_edges(stretch, places_along(stretch.length())))
    drawn = np.concatenate(found)
    target = outline_points(outline)
    drawing = svg.Picture(skeleton.frame.bounds(skeleton.ink.shape))
    drawing.ink(outline.path)
    drawing.path(outline.path, svg.TEXT, 0.4)
    for points, distances, colour in (
        (target, missed_by(found, target)[0], MISS_COLOUR),
        (drawn, outside_distance(outline)(drawn), SPILL_COLOUR),
    ):
        for (x, y), d in zip(points, distances, strict=True):
            if d > SHOWN:
                drawing.dot(float(x), float(y), colour, 0.6 + 0.6 * float(d))
    return drawing


def run(project: Project) -> Report:
    outline, skeleton = Outline.load(project), Skeleton.load(project)
    strokes, numbers = fitted(Plan.load(project), outline)
    data = [{"name": s.name, "stretches": [asdict(p) for p in s.stretches]} for s in strokes]
    (project.out / FILE).write_text(json.dumps(data, indent=1))
    picture(outline, skeleton, strokes).save(project.out / "6-fit.svg")
    misses_picture(outline, skeleton, strokes).save(project.out / "6-misses.svg")
    return Report(
        f"misses {numbers['typical']:.1f} font units, at worst {numbers['worst']:.1f};"
        + f" {numbers['controls']} controls, {numbers['added']} added",
        [],
    )
