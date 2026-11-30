"""The stages of the pipeline, in the order they run."""

from collections.abc import Callable
from dataclasses import dataclass

from . import graph, outline, plan, skeleton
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
]
