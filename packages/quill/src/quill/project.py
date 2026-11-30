"""A project: a folder with project.json, the hand-written plan and the generated out/ folder."""

import json
from dataclasses import dataclass, fields
from pathlib import Path
from typing import Any

from .errors import QuillError

PROJECTS = Path(__file__).resolve().parents[2] / "projects"


@dataclass(frozen=True)
class Raster:
    # pixels per font unit, and the empty margin around the letters in font units
    scale: float = 1.0
    pad: int = 40


@dataclass(frozen=True)
class Graph:
    # dead ends of the skeleton shorter than this, in pixels, are dropped as noise
    prune: int = 20
    # the zone of a crossing, in widths of the stroke there
    zone: float = 1.0
    # how far along an arm its direction is read, in widths of the stroke
    reach: float = 0.75
    # arms turning by more than this many degrees through a crossing are not paired
    turn: float = 60.0


@dataclass(frozen=True)
class Project:
    name: str
    dir: Path
    font: Path
    # what the project writes: a text, shaped with the font, or a single glyph of it by name
    text: str
    glyph: str | None
    # for a text, the folder of the font's glyph projects its strokes are composed from
    glyphs: Path | None
    raster: Raster
    graph: Graph

    @property
    def out(self) -> Path:
        return self.dir / "out"


def settings[T: (Raster, Graph)](kind: type[T], section: str, values: dict[str, Any]) -> T:
    known = {f.name for f in fields(kind)}
    unknown = set(values) - known
    if unknown:
        raise QuillError(
            f'unknown settings in "{section}": {", ".join(sorted(unknown))}; '
            f"known ones are {', '.join(sorted(known))}"
        )
    return kind(**values)


def load(name_or_path: str) -> Project:
    """Finds a project by its folder, or by its name under projects/."""
    path = Path(name_or_path)
    folder = path if (path / "project.json").exists() else PROJECTS / name_or_path
    config_file = folder / "project.json"
    if not config_file.exists():
        raise QuillError(f"no project at {path} or {folder}")
    try:
        config = json.loads(config_file.read_text())
    except json.JSONDecodeError as error:
        raise QuillError(f"{config_file} is not valid JSON: {error}") from error

    if "font" not in config:
        raise QuillError(f"{config_file} needs a font")
    if ("text" in config) == ("glyph" in config):
        raise QuillError(f"{config_file} needs either a text or a glyph")
    font = (folder / config["font"]).resolve()
    if not font.exists():
        raise QuillError(f"the font {font} does not exist")
    if not config.get("text", config.get("glyph")):
        raise QuillError(f"the text or glyph in {config_file} is empty")
    return Project(
        name=folder.name,
        dir=folder,
        font=font,
        text=config.get("text", config.get("glyph", "")),
        glyph=config.get("glyph"),
        glyphs=(folder / config["glyphs"]).resolve() if "glyphs" in config else None,
        raster=settings(Raster, "raster", config.get("raster", {})),
        graph=settings(Graph, "graph", config.get("graph", {})),
    )
