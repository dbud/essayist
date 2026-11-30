"""The stages of the pipeline, in the order they run."""

from collections.abc import Callable
from dataclasses import dataclass

from . import export, fit, graph, outline, pen, plan, skeleton
from .project import Project
from .report import Report


@dataclass(frozen=True)
class Stage:
    name: str
    # the files a stage writes share this stem: 1-outline.json, 1-outline.svg
    stem: str
    title: str
    about: str
    run: Callable[[Project], Report]
    # more pictures the stage draws, by stem, each with what it shows
    more: tuple[tuple[str, str], ...] = ()


STAGES = [
    Stage(
        "outline",
        "1-outline",
        "Outline",
        "The letters as the font draws them. Each contour has its own colour; the dot marks where"
        + " it starts.",
        outline.run,
    ),
    Stage(
        "skeleton",
        "2-skeleton",
        "Skeleton",
        "The filled letters as an image, thinned to a line down the middle of every stroke. The"
        + " colour of the line shows how wide the stroke is there: blue thin, red thick.",
        skeleton.run,
    ),
    Stage(
        "graph",
        "3-graph",
        "Graph",
        "The skeleton as strands: continuous curves, each in its own colour. Near a crossing,"
        + " inside the dashed circle, the skeleton bends towards the corners of the ink, so the"
        + " arms that carry on most straight are joined by a smooth curve, drawn dashed. Hollow"
        + " dots are stroke ends.",
        graph.run,
    ),
    Stage(
        "plan",
        "4-plan",
        "Plan",
        "The pen strokes from plan.quill, or the suggested plan without one. The colour shows"
        + " when the pen gets there, from red at the start to violet at the end, and the arrows"
        + " which way it goes. Grey dashes mark parts of the letters no stroke draws.",
        plan.run,
    ),
    Stage(
        "pen",
        "5-pen",
        "Pen",
        "The strokes the fit starts from: a smooth path through each stroke of the plan, its"
        + " control points as rings, and a round nib as wide as the stroke there, drawn every so"
        + " often in grey. The nib swept along the path paints the shape in colour; blue and"
        + " orange are its left and right edges, worked out from the moving nib.",
        pen.run,
    ),
    Stage(
        "fit",
        "6-fit",
        "Fit",
        "The pen fitted to the letters: each stroke a chain of smooth stretches, joined only"
        + " where the pen turns back, each with a smooth path and a nib whose two half axes and"
        + " angle change smoothly. Grey nibs show the pen every so often. Grey ink is what no"
        + " stroke paints; magenta is paint outside the letters. Cyan dots are where the fit"
        + " added a knot to follow the letter more closely.",
        fit.run,
        (
            (
                "6-nib",
                "The nib along each stretch: its two half axes, blue and orange, and its angle,"
                + " green. A smooth pen changes them without jumps or wobbles.",
            ),
            (
                "6-misses",
                "Where the fit is off: points of the outline more than half a font unit from"
                + " the edge of every stroke in magenta, points of an edge outside the ink in"
                + " blue, each dot as large as it is off.",
            ),
        ),
    ),
    Stage(
        "export",
        "7-export",
        "Export",
        "The strokes exported for the app, read back and drawn at moments of the writing, left"
        + " to right: the nib stamped along each stroke as far as the pen has got, clipped to"
        + " the letters as the app clips it.",
        export.run,
    ),
]
