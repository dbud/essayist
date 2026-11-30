"""The stages of the pipeline, in the order they run."""

from collections.abc import Callable
from dataclasses import dataclass

from . import compose, export, fit, graph, outline, pen, plan, skeleton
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
        "Glyph outlines shaped with HarfBuzz, so kerning and contextual forms apply; font units,"
        + " y down. Each contour in its own colour; the dot marks its start point.",
        outline.run,
    ),
    Stage(
        "skeleton",
        "2-skeleton",
        "Skeleton",
        "The glyphs rasterised at one pixel per font unit and thinned to a one-pixel medial"
        + " axis; the distance transform gives the local stroke width, from blue for thin to red"
        + " for thick.",
        skeleton.run,
    ),
    Stage(
        "graph",
        "3-graph",
        "Graph",
        "The medial axis as a graph of strands. Inside crossings (dashed circles) the axis bends"
        + " towards the corners of the ink and cannot be trusted, so the arms are paired by good"
        + " continuation and joined by cubic Bézier bridges (dashed). Hollow dots are stroke"
        + " ends.",
        graph.run,
    ),
    Stage(
        "plan",
        "4-plan",
        "Plan",
        "Strokes as ordered, directed walks over the strands, written by hand in plan.quill."
        + " Colour encodes time along the writing, red to violet; arrows give the direction.",
        plan.run,
    ),
    Stage(
        "pen",
        "5-pen",
        "Pen",
        "The pen model and the initial guess. A stroke is a chain of stretches, joined with"
        + " only C⁰ continuity where the plan turns back on itself. Each stretch is a path and an"
        + " elliptical nib (semi-axes a, b and orientation φ), all clamped cubic B-splines on"
        + " shared knots, so C² along the stretch. The painted region is the envelope of the"
        + " moving ellipse, its two sides in blue and orange. The guess: a least-squares spline"
        + " through the strands of the plan, with a circular nib of the measured width. Rings are"
        + " control points; grey ellipses sample the nib.",
        pen.run,
    ),
    Stage(
        "fit",
        "6-fit",
        "Fit",
        "Nonlinear least squares over every control point (trust-region reflective). Residuals:"
        + " the distance from each outline sample to the nearest envelope, the distance outside"
        + " the ink of each envelope sample, C⁰ joins at turns, and the second derivatives of"
        + " the path and the nib as a smoothness penalty. The Jacobian is analytic and sparse,"
        + " differentiated through the root-finding that locates the envelope on the ellipse."
        + " Spans that still miss by more than a tolerance get a knot (Boehm insertion), and the"
        + " fit runs again. Cyan: inserted knots; grey: ink left unpainted; magenta: paint"
        + " outside the glyphs.",
        fit.run,
        (
            (
                "6-misses",
                "Residuals of the fit: outline samples more than 0.5 font units (1/2048 em)"
                + " from every envelope in magenta, envelope samples outside the ink in blue,"
                + " marker size growing with the miss.",
            ),
        ),
    ),
    Stage(
        "export",
        "7-export",
        "Export",
        "The fitted splines and the timing of each stretch as a typed TypeScript module for the"
        + " app. Time is a table along each stretch, linear in between. The top speed of the pen"
        + " goes as a power of the radius of curvature and falls on wide shades; the speed"
        + " changes at a bounded rate and is zero at both ends of every stretch, including the"
        + " turn-backs. Here it is read back and rendered at uniform time steps by stamping the"
        + " nib along each path as far as the pen has got, clipped to the glyphs, as the app"
        + " does on a canvas.",
        export.run,
        (
            (
                "7-speed",
                "The speed of the pen along the strokes, from blue at rest to red at its fastest.",
            ),
        ),
    ),
]

COMPOSE = Stage(
    "compose",
    "6-fit",
    "Compose",
    "The text written glyph by glyph: each glyph's strokes, fitted once in its own glyph"
    + " project, moved to where shaping places the glyph. Grey is ink nothing paints; magenta is"
    + " paint outside the glyphs.",
    compose.run,
    (
        (
            "6-misses",
            "Residuals of the composed strokes against the outline of the text: outline samples"
            + " more than 0.5 font units from every envelope in magenta, envelope samples outside"
            + " the ink in blue.",
        ),
    ),
)


def stages_for(project: Project) -> list[Stage]:
    """The stages a project runs: all of them for a glyph or a text fitted whole; for a text
    composed from glyphs, the outline and skeleton of the text, the composing, and the
    export."""
    if project.glyphs is None:
        return STAGES
    by_name = {stage.name: stage for stage in STAGES}
    return [by_name["outline"], by_name["skeleton"], COMPOSE, by_name["export"]]
