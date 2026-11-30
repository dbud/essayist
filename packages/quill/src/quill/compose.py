"""Stage 6 of a text: the strokes of its glyphs, each fitted once in its own glyph project, moved
to where shaping places the glyph. A glyph whose project does not exist yet gets one, with the
suggested plan, and is fitted first. The result is written as the fit of the text, so the
export works on it unchanged, and writes the glyphs one after another.
"""

import json
import os
from pathlib import Path

from . import fit
from .errors import QuillError
from .model import Outline
from .outline import Font
from .pen import Stretch
from .project import Project, load
from .report import Report
from .skeleton import Skeleton


def folder_name(glyph: str) -> str:
    """The folder of a glyph's project: its name with an underscore after each capital, so that
    E and e get folders of their own on file systems that ignore case."""
    return "".join(c + "_" if c.isupper() else c for c in glyph)


def glyph_project(project: Project, glyph: str) -> Project:
    """The project of a glyph of the text, made first if it does not exist yet, and fitted again
    if its settings or its plan changed since its last fit."""
    assert project.glyphs is not None
    folder = project.glyphs / folder_name(glyph)
    if not (folder / "project.json").exists():
        folder.mkdir(parents=True, exist_ok=True)
        config = {
            "font": os.path.relpath(project.font, folder),
            "glyph": glyph,
            "raster": {"scale": project.raster.scale, "pad": project.raster.pad},
            "graph": {"prune": project.graph.prune},
        }
        (folder / "project.json").write_text(json.dumps(config, indent=2) + "\n")
    found = load(str(folder))
    result = found.out / fit.FILE
    sources = [folder / "project.json", folder / "plan.quill"]
    if not result.exists() or any(
        s.exists() and s.stat().st_mtime > result.stat().st_mtime for s in sources
    ):
        from .runner import run_project

        run_project(found, say=lambda line: print(f"  {glyph}: {line.strip()}"))
    return found


def placed(fitted: list[dict], x: float) -> list[fit.Fitted]:
    strokes = []
    for stroke in fitted:
        stretches = []
        for s in stroke["stretches"]:
            path = [(px + x, py) for px, py in s["path"]]
            stretches.append(Stretch(**{**s, "path": path}))
        strokes.append(fit.Fitted(stroke["name"], stretches, [[] for _ in stretches]))
    return strokes


def run(project: Project) -> Report:
    if project.glyphs is None:
        raise QuillError(f"{project.name} names no folder of glyphs to compose its text from")
    shaped = Font(project).shape(project.text)
    strokes = []
    for glyph, x in shaped:
        source = glyph_project(project, glyph)
        fitted = json.loads((source.out / fit.FILE).read_text())
        strokes += placed(fitted, x)
    data = [{"name": s.name, "stretches": [vars(p) for p in s.stretches]} for s in strokes]
    (project.out / fit.FILE).write_text(json.dumps(data, indent=1))
    outline, skeleton = Outline.load(project), Skeleton.load(project)
    fit.picture(outline, skeleton, strokes).save(project.out / "6-fit.svg")
    fit.misses_picture(outline, skeleton, strokes).save(project.out / "6-misses.svg")
    folder = Path(os.path.relpath(project.glyphs, project.dir))
    return Report(f"{len(strokes)} strokes from {len(shaped)} glyphs in {folder}", [])
