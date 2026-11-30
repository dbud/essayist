"""Stage 2: the letters as an image, thinned to a line down the middle of every stroke."""

import json
import math
from dataclasses import dataclass
from typing import Self, cast

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from skimage.morphology import skeletonize

from . import svg
from .errors import QuillError
from .model import Bounds, Outline
from .project import Project
from .report import Report

FILE = "2-skeleton.npz"


@dataclass(frozen=True)
class Frame:
    """Places the image in font units: the centre of pixel (row, col) is at to_units(row, col)."""

    x: float
    y: float
    scale: float

    def to_units(self, row: float, col: float) -> tuple[float, float]:
        return self.x + col / self.scale, self.y + row / self.scale

    def bounds(self, shape: tuple[int, ...]) -> Bounds:
        height, width = shape
        return self.x, self.y, width / self.scale, height / self.scale


@dataclass(frozen=True)
class Skeleton:
    ink: np.ndarray
    line: np.ndarray
    # the distance from every ink pixel to the nearest empty one: half the width of the stroke
    distance: np.ndarray
    frame: Frame

    def width(self, row: int, col: int) -> float:
        """The width of the stroke at a pixel, in font units."""
        return 2 * float(self.distance[row, col]) / self.frame.scale

    def save(self, project: Project) -> None:
        f = self.frame
        np.savez_compressed(
            project.out / FILE,
            ink=self.ink,
            line=self.line,
            distance=self.distance,
            frame=np.array([f.x, f.y, f.scale]),
        )

    @classmethod
    def load(cls, project: Project) -> Self:
        path = project.out / FILE
        if not path.exists():
            raise QuillError(f"{path} is missing; run the earlier stages first")
        data = np.load(path)
        x, y, scale = data["frame"].tolist()
        return cls(data["ink"], data["line"], data["distance"], Frame(x, y, scale))


def as_mask(picture: Image.Image) -> np.ndarray:
    """A 1-bit picture as a true boolean array. Converting it directly keeps the stored bytes,
    255 for set pixels, and scikit-image's thinning reads those as indexes and crashes."""
    return np.asarray(picture, dtype=np.uint8) != 0


def rasterize(outline: Outline, project: Project) -> tuple[np.ndarray, Frame]:
    left, top, width, height = outline.bounds
    pad, scale = project.raster.pad, project.raster.scale
    frame = Frame(left - pad, top - pad, scale)
    shape = (math.ceil((height + 2 * pad) * scale), math.ceil((width + 2 * pad) * scale))
    ink = np.zeros(shape, bool)
    for glyph in sorted({c.glyph for c in outline.contours}):
        # within a glyph, inner contours cut holes: a pixel inside an even number is empty;
        # where glyphs overlap, their ink adds up
        own = np.zeros(shape, bool)
        for contour in (c for c in outline.contours if c.glyph == glyph):
            mask = Image.new("1", (shape[1], shape[0]))
            ImageDraw.Draw(mask).polygon(
                [((x - frame.x) * scale, (y - frame.y) * scale) for x, y in contour.points], fill=1
            )
            own ^= as_mask(mask)
        ink |= own
    return ink, frame


def thin(outline: Outline, project: Project) -> Skeleton:
    ink, frame = rasterize(outline, project)
    distance = cast(np.ndarray, ndimage.distance_transform_edt(ink))
    return Skeleton(ink, skeletonize(ink), distance, frame)


def thickness_colours(widths: np.ndarray) -> np.ndarray:
    """RGBA colours from blue for the thinnest stroke to red for the thickest."""
    t = widths / max(float(widths.max()), 1)
    return np.stack(
        [t * 230, np.full_like(t, 60), (1 - t) * 230, np.full_like(t, 255)], axis=-1
    ).astype(np.uint8)


def picture(outline: Outline, result: Skeleton) -> svg.Picture:
    bounds = result.frame.bounds(result.ink.shape)
    drawing = svg.Picture(bounds)
    drawing.ink(outline.path)
    # a pixel wider, so the line still shows when the picture is scaled down
    widths = ndimage.grey_dilation(np.where(result.line, result.distance, 0), size=(3, 3))
    pixels = np.zeros((*result.ink.shape, 4), np.uint8)
    shown = widths > 0
    pixels[shown] = thickness_colours(widths[shown])
    drawing.image(Image.fromarray(pixels), bounds)
    return drawing


def run(project: Project) -> Report:
    outline = Outline.load(project)
    result = thin(outline, project)
    result.save(project)

    rows, cols = np.nonzero(result.line)
    points = []
    for row, col in zip(rows.tolist(), cols.tolist(), strict=True):
        x, y = result.frame.to_units(row, col)
        points.append([round(x, 1), round(y, 1), round(result.width(row, col), 1)])
    (project.out / "2-skeleton.json").write_text(json.dumps({"points": points}))
    picture(outline, result).save(project.out / "2-skeleton.svg")

    widths = [w for _, _, w in points]
    return Report(
        f"{len(points)} skeleton pixels, strokes {min(widths):.0f} to {max(widths):.0f} wide"
    )
