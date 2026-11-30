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

import numpy as np
import shapely
from PIL import Image, ImageDraw
from scipy.interpolate import BSpline
from scipy.optimize import least_squares
from scipy.sparse import lil_matrix
from scipy.spatial import KDTree
from shapely import unary_union
from shapely.geometry.base import BaseGeometry

from . import svg
from .model import Outline, Plan
from .outline import filled, flattened
from .pen import ANGLES, Stretch, draw_stretch, edges, starting, stretch_edges, stretches_of, swept
from .project import Project
from .report import Report
from .skeleton import Frame, Skeleton, as_mask

FILE = "6-fit.json"
# the outline is checked at points this many font units apart
OUTLINE_STEP = 4.0
# the edges of each stretch are checked at places this many font units apart along it, closer
# than the points of the outline, so a matching edge passes close to each of them
SAMPLE_STEP = 2.0
# how much a bend in a path, or a change in the nib, counts against a font unit of miss: the
# second derivatives along the stretch are checked every BEND_STEP font units
BEND_STEP = 10.0
PATH_BEND = 30.0
NIB_BEND = 200.0
ANGLE_BEND = 200.0
# how much the ends of two stretches joined at a turn count against being apart
JOIN = 10.0
# the fit of a round stops after this many tries of the strokes, or once a try improves the
# fit by less than this share
TRIES = 400
SETTLED = 1e-4
# a span of a stretch that misses the letters by more than this many font units gets a knot in
# its middle, and the fit runs again, at most this many rounds; no span gets shorter than
# SHORTEST_SPAN font units
TOLERANCE = 3.0
ROUNDS = 5
SHORTEST_SPAN = 20.0
ADDED_COLOUR = "#00b8d4"
SHORT_COLOUR = (150, 150, 150, 255)
SPILLED_COLOUR = (220, 0, 200, 255)
MISS_COLOUR = "#d81b9a"
SPILL_COLOUR = "#1f6fff"
# misses smaller than this many font units are not drawn
SHOWN = 0.5
CHART_WIDTH = 900
CHART_HEIGHT = 140
CHART_GAP = 40
A_COLOUR = "#1f6fff"
B_COLOUR = "#e08a00"
ANGLE_COLOUR = "#2e9e44"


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


def outside_distance(outline: Outline):
    """How far a point is outside the ink, in font units, measured to the outline itself:
    nothing inside."""
    ink = filled(outline)
    shapely.prepare(ink)
    rim = np.concatenate([np.array(r) for c in outline.contours for r in flattened(c.d, 0.25)])
    nearest = KDTree(rim)

    def at(points: np.ndarray) -> np.ndarray:
        inside = shapely.contains_xy(ink, points[:, 0], points[:, 1])
        return np.where(inside, 0.0, np.asarray(nearest.query(points)[0]))

    return at


def missed_by(found: list[np.ndarray], target: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """How far each point of the outline is from the nearest edge, measured to the lines
    between the points of each edge, not just to the points; and the nearest of those points."""
    drawn = np.concatenate(found)
    line = np.concatenate([np.full(len(f), k) for k, f in enumerate(found)])
    nearest = np.asarray(KDTree(drawn).query(target)[1])
    best = np.linalg.norm(drawn[nearest] - target, axis=1)
    for step in (-1, 1):
        other = np.clip(nearest + step, 0, len(drawn) - 1)
        same = line[other] == line[nearest]
        a, b = drawn[nearest], drawn[other]
        ab = b - a
        share = np.clip(((target - a) * ab).sum(1) / np.maximum((ab * ab).sum(1), 1e-12), 0, 1)
        gap = np.linalg.norm(a + share[:, None] * ab - target, axis=1)
        best = np.where(same, np.minimum(best, gap), best)
    return best, nearest


def bending(knots: np.ndarray, path, a, b, angle, u: np.ndarray, length: float) -> np.ndarray:
    """How much the path bends and the nib changes, at the places u: their second derivatives
    along the stretch, per font unit of its length, weighed by the length each place stands
    for, so the sum does not depend on how many controls the stretch has."""
    weight = math.sqrt(length / len(u))
    parts = []
    for values, scale in ((path, PATH_BEND), (a, NIB_BEND), (b, NIB_BEND), (angle, ANGLE_BEND)):
        second = BSpline(knots, values, 3).derivative(2)(u) / length**2
        parts.append(scale * weight * np.asarray(second).ravel())
    return np.concatenate(parts)


def controls_at(knots: np.ndarray, u: np.ndarray) -> list[range]:
    """The controls of a cubic B-spline that shape it at each place u: four in a row."""
    count = len(knots) - 4
    span = np.clip(np.searchsorted(knots, u, side="right") - 4, 0, count - 4)
    return [range(int(j), int(j) + 4) for j in span]


def reach(layout, knots, places, bends, joins, start, target, rows: int) -> lil_matrix:
    """Which controls each residual can move: a control shapes its stretch only near it, so a
    point of an edge, or of the outline next to it, depends on a few controls only. The fit
    can then try many far-apart controls at once."""
    found = lil_matrix((rows, len(start)), dtype=int)
    owners = owners_of(places)
    drawn = []
    for k in range(len(places)):
        path, a, b, angle = layout.unpack(start, k)
        drawn += list(edges(knots[k], path, a, b, angle, places[k]))
    nearest = np.asarray(KDTree(np.concatenate(drawn)).query(target, k=6)[1])
    row = 0
    for near in nearest:
        for i in near.tolist():
            k, u = owners[i]
            for column in layout.columns(k, controls_at(knots[k], np.array([u]))[0]):
                found[row, column] = 1
        row += 1
    for k, u in owners:
        for column in layout.columns(k, controls_at(knots[k], np.array([u]))[0]):
            found[row, column] = 1
        row += 1
    for a, b in joins:
        ends = layout.columns(a, [layout.sizes[a] - 1]) + layout.columns(b, [0])
        for _ in range(2):
            for column in ends:
                found[row, column] = 1
            row += 1
    for k, u in enumerate(bends):
        n, at = layout.sizes[k], layout.starts[k]
        spans = controls_at(knots[k], u)
        for controls in spans:
            for d in range(2):
                for j in controls:
                    found[row + d, at + d * n + j] = 1
            row += 2
        for r in (2, 3, 4):
            for controls in spans:
                for j in controls:
                    found[row, at + r * n + j] = 1
                row += 1
    assert row == rows
    return found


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


def solve(stretches, places, joins, target, outside) -> tuple[list[Stretch], list]:
    """The stretches moved to fit the letters, and how far each outline point and each edge
    point is off at the end, with the stretch and the place along it that it belongs to."""
    layout = Layout(stretches)
    knots = [np.array(s.knots) for s in stretches]
    lengths = [len(u) * SAMPLE_STEP for u in places]
    bends = [np.linspace(0, 1, max(8, round(n / BEND_STEP))) for n in lengths]

    def drawn_at(x: np.ndarray) -> tuple[list[np.ndarray], list, list]:
        found, ends, smooth = [], [], []
        for k in range(len(stretches)):
            path, a, b, angle = layout.unpack(x, k)
            found += list(edges(knots[k], path, a, b, angle, places[k]))
            ends.append((path[0], path[-1]))
            smooth.append(bending(knots[k], path, a, b, angle, bends[k], lengths[k]))
        return found, ends, smooth

    def residuals(x: np.ndarray) -> np.ndarray:
        found, ends, smooth = drawn_at(x)
        missed = missed_by(found, target)[0]
        spilled = outside(np.concatenate(found))
        joined = [JOIN * (ends[a][1] - ends[b][0]) for a, b in joins]
        return np.concatenate([missed, spilled, *joined, *smooth])

    start = layout.pack(stretches)
    rows = len(residuals(start))
    result = least_squares(
        residuals,
        start,
        jac_sparsity=reach(layout, knots, places, bends, joins, start, target, rows),
        max_nfev=TRIES,
        ftol=SETTLED,
        x_scale="jac",
        method="trf",
    )
    moved = []
    for k, s in enumerate(stretches):
        path, a, b, angle = layout.unpack(result.x, k)
        points = [tuple(p) for p in path.tolist()]
        moved.append(Stretch(s.name, s.knots, points, a.tolist(), b.tolist(), angle.tolist()))
    owners = owners_of(places)
    found, _, _ = drawn_at(result.x)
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


def nib_picture(strokes: list[Fitted]) -> svg.Picture:
    """For each stretch, the nib along it: its half axes a and b, scaled to the largest, and its
    angle, from -180° at the bottom to 180° at the top."""
    rows = [(stroke.name, s, k) for stroke in strokes for k, s in enumerate(stroke.stretches)]
    drawing = svg.Picture((0, 0, CHART_WIDTH, len(rows) * (CHART_HEIGHT + CHART_GAP)))
    u = np.linspace(0, 1, 400)
    x = u * CHART_WIDTH
    for row, (name, stretch, k) in enumerate(rows):
        top = row * (CHART_HEIGHT + CHART_GAP) + CHART_GAP
        a, b = stretch.spline(stretch.a)(u), stretch.spline(stretch.b)(u)
        angle = np.degrees(stretch.spline(stretch.angle)(u))
        largest = float(max(a.max(), b.max(), 1))
        drawing.line([(0, top + CHART_HEIGHT), (CHART_WIDTH, top + CHART_HEIGHT)], svg.TEXT, 0.5)
        for values, scale, colour in (
            (a, largest, A_COLOUR),
            (b, largest, B_COLOUR),
            ((angle + 180) % 360, 360, ANGLE_COLOUR),
        ):
            ys = top + CHART_HEIGHT * (1 - values / scale)
            drawing.line(list(zip(x.tolist(), ys.tolist(), strict=True)), colour, 1.2)
        label = f"{name}, stretch {k + 1}: a blue, b orange, up to {largest:.0f}; angle green"
        drawing.label(CHART_WIDTH / 2, top - 14, label, svg.TEXT, 11)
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
    nib_picture(strokes).save(project.out / "6-nib.svg")
    misses_picture(outline, skeleton, strokes).save(project.out / "6-misses.svg")
    return Report(
        f"misses {numbers['typical']:.1f} font units, at worst {numbers['worst']:.1f};"
        + f" {numbers['controls']} controls, {numbers['added']} added",
        [],
    )
