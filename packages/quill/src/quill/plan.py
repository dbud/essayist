"""Stage 4: the pen strokes. plan.quill says which strands the pen follows, in which order and
direction; this stage checks it against the graph and lays out the path of every stroke.

Without a plan.quill, the stage uses the suggested plan, which it always writes to
out/plan.suggested.quill as a start for editing.
"""

import math
from dataclasses import dataclass

import numpy as np

from . import svg
from .errors import QuillError
from .model import Graph, LinePoint, Node, Outline, Plan, Step, Strand, Stroke
from .plan_file import StepText, StrokeText, parse
from .project import Project
from .report import Report
from .skeleton import Skeleton

PLAN_FILE = "plan.quill"
SUGGESTED_FILE = "plan.suggested.quill"
# a part of a strand no stroke draws is reported when it is longer than this many stroke widths
MISSED_WIDTHS = 2


def walk(strand: Strand, start: int, end: int, reversed: bool) -> list[int]:
    """The point indexes from start to end. A closed strand wraps round, all the way if start
    and end are the same point."""
    if not strand.closed:
        return list(range(start, end - 1, -1) if reversed else range(start, end + 1))
    count = len(strand.points)
    step = -1 if reversed else 1
    indexes, i = [start], start
    while True:
        i = (i + step) % count
        indexes.append(i)
        if i == end:
            return indexes


@dataclass(frozen=True)
class Gap:
    """A run of strand points no stroke draws."""

    strand: Strand
    indexes: list[int]

    @property
    def points(self) -> list[LinePoint]:
        return [self.strand.points[i] for i in self.indexes]


def resolve_step(step: StepText, strand: Strand, origin: str) -> tuple[Step, list[int]]:
    """The step laid out on its strand, and the point indexes it draws. Where the strand passes
    a node twice, as a stroke that crosses itself does, "from" and "to" take the first pass
    the pen comes to."""
    places = strand.places()
    last = len(strand.points) - 1
    ahead = -1 if step.reversed else 1

    def index_of(node: str, after: int | None) -> int:
        if node not in places:
            raise QuillError(
                f"{origin}: {node} is not on {strand.id}, which meets {', '.join(places)}"
            )
        options = sorted(places[node], key=lambda i: i * ahead)
        if after is None or strand.closed:
            return options[0]
        later = [i for i in options if (i - after) * ahead > 0]
        if not later:
            direction = "backwards" if step.reversed else "forwards"
            raise QuillError(
                f"{origin}: going {direction} from there, {strand.id} never reaches {node}"
            )
        return later[0]

    if step.start is not None:
        start, start_node = index_of(step.start, None), step.start
    elif strand.closed and places:
        raise QuillError(f'{origin}: {strand.id} is closed, so say where to join it with "from"')
    elif strand.closed:
        # a ring away from any crossing has no node to name, so the strand stands for its place
        start, start_node = 0, strand.id
    else:
        start = last if step.reversed else 0
        start_node = end_node(strand.end if step.reversed else strand.start)

    if step.end is not None:
        end, stop = index_of(step.end, start), step.end
    elif strand.closed:
        end, stop = start, start_node
    else:
        end = 0 if step.reversed else last
        stop = end_node(strand.start if step.reversed else strand.end)

    indexes = walk(strand, start, end, step.reversed)
    return Step(strand.id, step.reversed, start, end, start_node, stop), indexes


def end_node(node: str | None) -> str:
    """The node at an end of an open strand, which always has one."""
    assert node is not None
    return node


def gap_hint(before: Step, strand: Strand, at: str, start: str, graph: Graph) -> str:
    """How a gap between two steps could be closed, if it can be."""
    hints = []
    if at in strand.places():
        hints.append(f'start the step at {at} with "from {at}"')
    previous = graph.strand(before.strand)
    if previous is not None and start in previous.places():
        hints.append(f'end the step before at {start} with "to {start}"')
    return "; " + ", or ".join(hints) if hints else ""


def distances(points: list[LinePoint]) -> np.ndarray:
    """How far along the line each point is, from the first."""
    if len(points) < 2:
        return np.zeros(len(points))
    steps = np.linalg.norm(np.diff(np.array(points)[:, :2], axis=0), axis=1)
    return np.concatenate([[0.0], np.cumsum(steps)])


def length_of(points: list[LinePoint]) -> float:
    return float(distances(points)[-1]) if points else 0.0


def turns_back(step: Step, following: Step) -> bool:
    """Whether the pen goes back along the strand it came, from the end of a strand."""
    same = following.strand == step.strand and following.start == step.end
    return same and following.reversed != step.reversed


def resolve(strokes: list[StrokeText], graph: Graph) -> tuple[list[Stroke], dict[str, set[int]]]:
    """The strokes laid out along their strands, and the point indexes each strand has drawn."""
    drawn: dict[str, set[int]] = {s.id: set() for s in graph.strands}
    result = []
    for text in strokes:
        steps, points, at = [], [], None
        for step_text in text.steps:
            strand = graph.strand(step_text.strand)
            if strand is None:
                raise QuillError(f"{text.origin}: there is no strand {step_text.strand}")
            step, indexes = resolve_step(step_text, strand, text.origin)
            if at is not None and step.start_node != at:
                raise QuillError(
                    f"{text.origin}: {step_text} starts at {step.start_node}, but the pen is at"
                    + f" {at}{gap_hint(steps[-1], strand, at, step.start_node, graph)}"
                )
            drawn[strand.id].update(indexes)
            points += [strand.points[i] for i in indexes]
            steps.append(step)
            at = step.end_node
        result.append(Stroke(text.name, steps, points, round(length_of(points), 1)))
    return result, drawn


def missed(graph: Graph, drawn: dict[str, set[int]]) -> list[Gap]:
    """Runs of strand points no stroke draws, long enough to matter."""
    found = []
    for strand in graph.strands:
        run: list[int] = []
        for i in [*range(len(strand.points)), None]:
            if i is not None and i not in drawn[strand.id]:
                run.append(i)
                continue
            if run:
                gap = Gap(strand, run)
                widest = max(w for _, _, w in gap.points)
                if length_of(gap.points) > MISSED_WIDTHS * widest:
                    found.append(gap)
            run = []
    return found


def warnings(gaps: list[Gap], drawn: dict[str, set[int]]) -> list[str]:
    found = []
    for gap in gaps:
        if not drawn[gap.strand.id]:
            found.append(f"no stroke draws {gap.strand.id}")
            continue
        x, y, _ = gap.points[len(gap.points) // 2]
        found.append(
            f"{gap.strand.id}: {length_of(gap.points):.0f} units around ({x:.0f}, {y:.0f})"
            + " are not drawn"
        )
    return found


def first_step(strand: Strand, nodes: dict[str, Node]) -> StepText:
    """How a suggested stroke follows a strand: from the crossing it branches off, if it does,
    or else from its end further left, as writing goes."""
    if strand.closed:
        return StepText(
            strand.id, False, strand.crossings[0][0] if strand.crossings else None, None
        )
    start, end = nodes[end_node(strand.start)], nodes[end_node(strand.end)]
    if (start.kind == "crossing") != (end.kind == "crossing"):
        return StepText(strand.id, end.kind == "crossing", None, None)
    return StepText(strand.id, end.x < start.x, None, None)


def suggest(graph: Graph) -> str:
    """A stroke for every strand, in writing order, each branch right after the strand it
    leaves."""
    nodes = {n.id: n for n in graph.nodes}
    steps = {s.id: first_step(s, nodes) for s in graph.strands}

    def begins_at(strand: Strand) -> Node | None:
        step = steps[strand.id]
        node = step.start or (strand.end if step.reversed else strand.start)
        return nodes[node] if node else None

    def branch_from(strand: Strand) -> str | None:
        """The crossing a strand branches off, if it does."""
        node = begins_at(strand)
        return node.id if node is not None and node.kind == "crossing" else None

    def x_of(strand: Strand) -> float:
        node = begins_at(strand)
        return node.x if node else strand.points[0][0]

    ordered: list[Strand] = []
    pending = sorted(graph.strands, key=x_of)
    for root in [s for s in pending if branch_from(s) is None]:
        queue = [root]
        while queue:
            strand = queue.pop(0)
            ordered.append(strand)
            passes = {node for node, _ in strand.crossings}
            queue += [
                s
                for s in pending
                if branch_from(s) in passes and s not in ordered and s not in queue
            ]
    ordered += [s for s in pending if s not in ordered]

    lines = [
        "# A suggested plan: a stroke for every strand. Edit it into plan.quill, next to",
        "# project.json. A stroke follows strands, joined by >; ~ follows a strand backwards,",
        '# and "from n4", "to n5" name the nodes where the pen joins and leaves a strand.',
        "",
    ]
    lines += [str(StrokeText(str(i + 1), [steps[s.id]], "")) for i, s in enumerate(ordered)]
    return "\n".join(lines) + "\n"


# the strokes are coloured in about this many steps, and get about this many arrows, in all
COLOUR_STEPS = 80
ARROWS = 24


def picture(outline: Outline, skeleton: Skeleton, plan: Plan, gaps: list[Gap]) -> svg.Picture:
    drawing = svg.Picture(skeleton.frame.bounds(skeleton.ink.shape))
    drawing.ink(outline.path)
    for gap in gaps:
        drawing.line(gap.points, "#9a9a9a", 2, dashed=True)

    # the colour of a line shows when the pen gets there, over all strokes
    total = sum(s.length for s in plan.strokes) or 1
    done = 0.0
    for stroke in plan.strokes:
        pts = stroke.points
        along = distances(pts)
        size = max(1, math.ceil(len(pts) / max(1, math.ceil(COLOUR_STEPS * stroke.length / total))))
        for k in range(0, len(pts) - 1, size):
            drawing.line(pts[k : k + size + 1], svg.progress((done + along[k]) / total), 2.5)
        arrows = max(1, round(ARROWS * stroke.length / total))
        for a in range(arrows):
            i = min(len(pts) - 2, int((a + 0.5) / arrows * (len(pts) - 1)))
            (x0, y0, _), (x1, y1, _) = pts[max(0, i - 3)], pts[min(len(pts) - 1, i + 3)]
            colour = svg.progress((done + along[i]) / total)
            drawing.arrow(pts[i][0], pts[i][1], x1 - x0, y1 - y0, colour)
        done += stroke.length

    for number, stroke in enumerate(plan.strokes, start=1):
        x, y, _ = stroke.points[0]
        drawing.dot(x, y, svg.TEXT, 4, hollow=True)
        drawing.label(x - 12 * drawing.unit, y, f"{number} {stroke.name}", svg.TEXT, 10)
    return drawing


def run(project: Project) -> Report:
    graph = Graph.load(project)
    suggestion = suggest(graph)
    (project.out / SUGGESTED_FILE).write_text(suggestion)

    plan_path = project.dir / PLAN_FILE
    if plan_path.exists():
        texts, source = parse(plan_path.read_text(), PLAN_FILE), PLAN_FILE
    else:
        texts, source = parse(suggestion, SUGGESTED_FILE), f"out/{SUGGESTED_FILE}"

    strokes, drawn = resolve(texts, graph)
    gaps = missed(graph, drawn)
    plan = Plan(strokes, warnings(gaps, drawn))
    plan.save(project)
    picture(Outline.load(project), Skeleton.load(project), plan, gaps).save(
        project.out / "4-plan.svg"
    )

    return Report(f"{len(strokes)} strokes from {source}", plan.warnings)
