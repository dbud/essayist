"""Stage 1: the outlines of the text in the font, as the font draws them."""

import math
import re

import uharfbuzz as hb
from fontTools.pens.basePen import BasePen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from shapely import Point as Spot
from shapely import Polygon, unary_union
from shapely.geometry.base import BaseGeometry

from . import svg
from .errors import QuillError
from .model import Contour, Outline
from .project import Project
from .report import Report

# a curve is flattened into this many straight steps, for the raster and the geometry
CURVE_STEPS = 16

Point = tuple[float, float]


def bezier(controls: list[Point], t: float) -> Point:
    """A point of a Bézier curve of any degree, by de Casteljau's construction."""
    while len(controls) > 1:
        controls = [
            (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            for a, b in zip(controls, controls[1:], strict=False)
        ]
    return controls[0]


COMMAND = re.compile(r"([MLQCZ])([^MLQCZ]*)")


def flattened(d: str, step: float = 1.0) -> list[list[Point]]:
    """The rings of SVG path data made of M, L, Q, C and Z commands, as points about step font
    units apart along lines and curves alike."""
    rings: list[list[Point]] = []
    for letter, args in COMMAND.findall(d):
        values = [float(v) for v in args.split()]
        pts = list(zip(values[::2], values[1::2], strict=True))
        if letter == "M":
            rings.append([pts[0]])
        elif letter in "LQC":
            controls = [rings[-1][-1], *pts]
            reach = sum(math.dist(a, b) for a, b in zip(controls, controls[1:], strict=False))
            count = max(1, math.ceil(reach / step))
            rings[-1] += [bezier(controls, i / count) for i in range(1, count + 1)]
    return [ring[:-1] if ring[-1] == ring[0] else ring for ring in rings]


def filled(outline: Outline) -> BaseGeometry:
    """The letters as a single shape: within a glyph, contours inside an odd number of others
    cut holes; where glyphs overlap, their ink adds up."""
    shapes = []
    for glyph in sorted({c.glyph for c in outline.contours}):
        rings = [
            Polygon(r) for c in outline.contours if c.glyph == glyph for r in flattened(c.d, 1.0)
        ]
        shape: BaseGeometry = rings[0]
        for ring in rings[1:]:
            shape = shape.symmetric_difference(ring)
        shapes.append(shape)
    return unary_union(shapes)


def reversed_path(d: str) -> str:
    """SVG path data of a contour drawn the other way round."""
    commands = [(letter, [float(v) for v in args.split()]) for letter, args in COMMAND.findall(d)]
    start = tuple(commands[0][1])
    segments, at = [], start
    for letter, values in commands[1:]:
        if letter == "Z":
            continue
        pts = list(zip(values[::2], values[1::2], strict=True))
        segments.append((letter, at, pts[:-1]))
        at = pts[-1]
    parts = [f"M{number(at[0])} {number(at[1])}"]
    for letter, begin, controls in reversed(segments):
        pts = [*reversed(controls), begin]
        parts.append(letter + " ".join(f"{number(x)} {number(y)}" for x, y in pts))
    return "".join(parts) + "Z"


def wound(contour: tuple[str, list[Point]], glyph: list[list[Point]]) -> tuple[str, list[Point]]:
    """A contour of a glyph turned so that the ink of the glyph winds one way and its holes the
    other, whichever way the font draws them: a contour inside an odd number of the glyph's
    other contours is a hole. Filled nonzero, the glyphs then keep their holes, and where they
    overlap their ink adds up."""
    d, points = contour
    inside = sum(Polygon(other).contains(Spot(points[0])) for other in glyph if other is not points)
    hole = inside % 2 == 1
    if Polygon(points).exterior.is_ccw == hole:
        return d, points
    return reversed_path(d), points[::-1]


def number(value: float) -> str:
    return f"{value:.1f}".removesuffix(".0")


class ContourPen(BasePen):
    """Records each contour twice: as SVG path data, and flattened into points."""

    def __init__(self, glyph_set):
        super().__init__(glyph_set)
        self.contours: list[tuple[str, list[Point]]] = []
        self.d: list[str] = []
        self.points: list[Point] = []

    def _command(self, letter: str, *pts: Point) -> None:
        self.d.append(letter + " ".join(f"{number(x)} {number(y)}" for x, y in pts))

    def _curve(self, letter: str, *pts: Point) -> None:
        start = self._getCurrentPoint()
        assert start is not None, "a curve starts where the contour is"
        self._command(letter, *pts)
        controls = [start, *pts]
        self.points += [bezier(controls, i / CURVE_STEPS) for i in range(1, CURVE_STEPS + 1)]

    def _moveTo(self, pt):
        self.d, self.points = [], [pt]
        self._command("M", pt)

    def _lineTo(self, pt):
        self._command("L", pt)
        self.points.append(pt)

    def _qCurveToOne(self, pt1, pt2):
        self._curve("Q", pt1, pt2)

    def _curveToOne(self, pt1, pt2, pt3):
        self._curve("C", pt1, pt2, pt3)

    def _closePath(self):
        self.d.append("Z")
        if self.points[-1] == self.points[0]:
            self.points.pop()
        self.contours.append(("".join(self.d), self.points))

    _endPath = _closePath


class Font:
    def __init__(self, project: Project):
        self.file = project.font
        self.tt = TTFont(project.font)
        self.face = hb.Face(hb.Blob.from_file_path(str(project.font)))

    def shape(self, text: str) -> list[tuple[str, float]]:
        """The glyphs of the text and where each one starts, with kerning and contextual forms."""
        buffer = hb.Buffer()
        buffer.add_str(text)
        buffer.guess_segment_properties()
        hb.shape(hb.Font(self.face), buffer)
        placed, x = [], 0
        for info, pos in zip(buffer.glyph_infos, buffer.glyph_positions, strict=True):
            if info.codepoint == 0:
                raise QuillError(f'{self.file.name} has no glyph for "{text[info.cluster]}"')
            placed.append((self.tt.getGlyphName(info.codepoint), x + pos.x_offset))
            x += pos.x_advance
        return placed


def outline(project: Project) -> Outline:
    font = Font(project)
    glyphs = font.tt.getGlyphSet()
    pen = ContourPen(glyphs)
    if project.glyph is not None and project.glyph not in glyphs:
        raise QuillError(f"{project.font.name} has no glyph named {project.glyph}")
    placed = [(project.glyph, 0)] if project.glyph is not None else font.shape(project.text)
    groups = []
    for name, x in placed:
        first = len(pen.contours)
        # fonts draw with y going up; SVG and images go down
        glyphs[name].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
        groups.append(range(first, len(pen.contours)))
    contours = [
        (glyph, *wound(pen.contours[i], [pen.contours[j][1] for j in indices]))
        for glyph, indices in enumerate(groups)
        for i in indices
    ]

    xs = [x for _, _, pts in contours for x, _ in pts]
    ys = [y for _, _, pts in contours for _, y in pts]
    left, top = math.floor(min(xs)), math.floor(min(ys))
    return Outline(
        text=project.text,
        font=project.font.name,
        units_per_em=font.face.upem,
        bounds=(left, top, math.ceil(max(xs)) - left, math.ceil(max(ys)) - top),
        contours=[
            Contour(f"c{i + 1}", d, [(round(x, 1), round(y, 1)) for x, y in pts], glyph)
            for i, (glyph, d, pts) in enumerate(contours)
        ],
    )


def picture(project: Project, result: Outline) -> svg.Picture:
    left, top, width, height = result.bounds
    margin = project.raster.pad
    drawing = svg.Picture((left - margin, top - margin, width + 2 * margin, height + 2 * margin))
    drawing.ink(result.path)
    for i, c in enumerate(result.contours):
        drawing.path(c.d, svg.colour(i), 1.5)
        x, y = c.points[0]
        drawing.dot(x, y, svg.colour(i), 3)
        drawing.label(x, y - 10 * drawing.unit, c.id, svg.colour(i))
    return drawing


def run(project: Project) -> Report:
    result = outline(project)
    result.save(project)
    picture(project, result).save(project.out / "1-outline.svg")
    return Report(f"{len(result.contours)} contours, bounds {list(result.bounds)}")
