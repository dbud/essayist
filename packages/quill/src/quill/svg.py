"""Builds the SVG pictures of the stages as text."""

import base64
import colorsys
import io
from collections.abc import Iterable, Iterator, Sequence
from contextlib import contextmanager
from html import escape
from pathlib import Path

from PIL import Image

from .model import Bounds

INK = "#d8d8d8"
TEXT = "#202020"
GOLDEN_RATIO = 0.618034
# lines and labels are sized in steps of this fraction of the picture, so they look the same
# whatever the size of the letters in font units
UNIT_FRACTION = 1 / 600


def colour(i: int, saturation: float = 0.75, value: float = 0.8) -> str:
    """A distinct colour for the i-th item: hues step by the golden ratio, so neighbours differ."""
    r, g, b = colorsys.hsv_to_rgb((i * GOLDEN_RATIO) % 1, saturation, value)
    return f"#{int(r * 255):02x}{int(g * 255):02x}{int(b * 255):02x}"


def progress(t: float) -> str:
    """A colour for how far along the pen is, from red at the start to violet at the end."""
    r, g, b = colorsys.hsv_to_rgb(0.75 * t, 0.85, 0.8)
    return f"#{int(r * 255):02x}{int(g * 255):02x}{int(b * 255):02x}"


def points(pts: Iterable[Sequence[float]]) -> str:
    return " ".join(f"{p[0]:.1f},{p[1]:.1f}" for p in pts)


class Picture:
    def __init__(self, bounds: Bounds):
        x, y, w, h = bounds
        self.unit: float = max(w, h) * UNIT_FRACTION
        self.parts: list[str] = [
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}"'
            + ' font-family="system-ui, sans-serif">',
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="white"/>',
        ]

    def ink(self, d: str, fill: str = INK) -> None:
        # the contours of the letters wind so that holes go the other way: see outline.wound()
        self.parts.append(f'<path d="{d}" fill="{fill}" fill-rule="nonzero"/>')

    def fill(
        self, rings: Iterable[Iterable[Sequence[float]]], fill: str, opacity: float = 1
    ) -> None:
        """Rings filled even-odd, so inner rings cut holes."""
        d = "".join("M" + "L".join(f"{p[0]:.1f} {p[1]:.1f}" for p in ring) + "Z" for ring in rings)
        self.parts.append(
            f'<path d="{d}" fill="{fill}" fill-opacity="{opacity}" fill-rule="evenodd"/>'
        )

    @contextmanager
    def moved(self, dx: float, dy: float) -> Iterator[None]:
        """What is drawn inside moved by dx and dy."""
        self.parts.append(f'<g transform="translate({dx:.1f} {dy:.1f})">')
        yield
        self.parts.append("</g>")

    def path(self, d: str, stroke: str, width: float = 1) -> None:
        self.parts.append(
            f'<path d="{d}" fill="none" stroke="{stroke}" stroke-width="{width * self.unit:.2f}"/>'
        )

    def line(
        self, pts: Iterable[Sequence[float]], stroke: str, width: float = 1, dashed: bool = False
    ) -> None:
        dash = f' stroke-dasharray="{2 * self.unit:.2f} {2 * self.unit:.2f}"' if dashed else ""
        self.parts.append(
            f'<polyline points="{points(pts)}" fill="none" stroke="{stroke}"'
            + f' stroke-width="{width * self.unit:.2f}"{dash}'
            + ' stroke-linejoin="round" stroke-linecap="round"/>'
        )

    def circle(self, x: float, y: float, r: float, stroke: str) -> None:
        self.parts.append(
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="none" stroke="{stroke}"'
            + f' stroke-width="{0.75 * self.unit:.2f}"'
            + f' stroke-dasharray="{3 * self.unit:.2f} {2 * self.unit:.2f}"/>'
        )

    def dot(self, x: float, y: float, fill: str, r: float = 2.5, hollow: bool = False) -> None:
        if hollow:
            paint = f'fill="white" stroke="{fill}" stroke-width="{self.unit:.2f}"'
        else:
            paint = f'fill="{fill}"'
        self.parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * self.unit:.2f}" {paint}/>')

    def arrow(self, x: float, y: float, dx: float, dy: float, stroke: str) -> None:
        """A chevron at (x, y) pointing along (dx, dy)."""
        length = (dx * dx + dy * dy) ** 0.5 or 1
        ux, uy = dx / length * 5 * self.unit, dy / length * 5 * self.unit
        wing = [(x - ux - uy, y - uy + ux), (x, y), (x - ux + uy, y - uy - ux)]
        self.line(wing, stroke, 1.5)

    def label(self, x: float, y: float, text: str, fill: str = TEXT, size: float = 9) -> None:
        # a white halo keeps a label readable over lines
        self.parts.append(
            f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size * self.unit:.1f}" fill="{fill}"'
            + f' stroke="white" stroke-width="{2.5 * self.unit:.2f}" paint-order="stroke"'
            + f' text-anchor="middle" dominant-baseline="central">{escape(text)}</text>'
        )

    def image(self, picture: Image.Image, bounds: Bounds) -> None:
        x, y, w, h = bounds
        data = io.BytesIO()
        picture.save(data, format="PNG")
        encoded = base64.b64encode(data.getvalue()).decode()
        self.parts.append(
            f'<image x="{x}" y="{y}" width="{w}" height="{h}" preserveAspectRatio="none"'
            + f' style="image-rendering: pixelated" href="data:image/png;base64,{encoded}"/>'
        )

    def save(self, path: Path) -> None:
        path.write_text("\n".join([*self.parts, "</svg>\n"]))
