"""Stage 3: the skeleton as a graph. Stroke ends and crossings are nodes, the lines between
them are edges.

Ids follow the position on the page, top to bottom then left to right, so they stay put when a
setting upstream changes a little.
"""

from collections import Counter
from dataclasses import dataclass
from typing import cast

import numpy as np
from scipy import ndimage

from . import svg
from .model import Edge, Graph, LinePoint, Node, NodeKind, Outline
from .project import Project
from .skeleton import Skeleton

Pixel = tuple[int, int]
NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
# a line pixel next to two pixels of the same node reads as a loop this short; it is noise
SHORTEST_LOOP = 6


@dataclass(frozen=True)
class Trace:
    """A run of line pixels from a node to a node, both given by their label."""

    start: int
    end: int
    pixels: list[Pixel]

    def reversed(self) -> Trace:
        return Trace(self.end, self.start, self.pixels[::-1])


def neighbour_counts(line: np.ndarray) -> np.ndarray:
    kernel = np.ones((3, 3), int)
    kernel[1, 1] = 0
    return ndimage.convolve(line.astype(int), kernel, mode="constant") * line


def trace(line: np.ndarray) -> tuple[np.ndarray, list[Trace]]:
    """Labels the node pixels, the ones without exactly two neighbours, and follows the line
    from every node to the next. A closed loop without any node gets a node of its own."""
    height, width = line.shape
    labelled = ndimage.label(line & (neighbour_counts(line) != 2), structure=np.ones((3, 3)))
    nodes, count = cast(tuple[np.ndarray, int], labelled)
    visited = np.zeros(line.shape, bool)
    traces: list[Trace] = []

    def neighbours(p: Pixel):
        for dr, dc in NEIGHBOURS:
            q = (p[0] + dr, p[1] + dc)
            if 0 <= q[0] < height and 0 <= q[1] < width and line[q]:
                yield q

    def follow(start: Pixel, first: Pixel) -> None:
        # between nodes every pixel has exactly two neighbours, so the way on is never in doubt
        pixels, previous, current = [start, first], start, first
        visited[first] = True
        while not nodes[current]:
            following = [q for q in neighbours(current) if q != previous]
            if len(following) != 1:
                raise RuntimeError(f"the skeleton line forks at pixel {current} without a node")
            previous, current = current, following[0]
            pixels.append(current)
            visited[current] = True
        traces.append(Trace(int(nodes[start]), int(nodes[current]), pixels))

    def from_nodes(pixels: list[Pixel]) -> None:
        for p in pixels:
            for q in neighbours(p):
                if not nodes[q] and not visited[q]:
                    follow(p, q)

    from_nodes([(int(r), int(c)) for r, c in np.argwhere(nodes > 0)])
    while (rest := np.argwhere(line & (nodes == 0) & ~visited)).size:
        count += 1
        ring = (int(rest[0][0]), int(rest[0][1]))
        nodes[ring] = count
        from_nodes([ring])

    return nodes, [t for t in traces if t.start != t.end or len(t.pixels) >= SHORTEST_LOOP]


def degrees(traces: list[Trace]) -> Counter[int]:
    """How many edge ends meet at each node; a loop counts twice."""
    return Counter([t.start for t in traces] + [t.end for t in traces])


def joined(traces: list[Trace]) -> list[Trace]:
    """Merges the two edges at a node that has only those two, so a stroke isn't split there."""
    while True:
        degree = degrees(traces)
        loops = {t.start for t in traces if t.start == t.end}
        node = next((n for n, d in degree.items() if d == 2 and n not in loops), None)
        if node is None:
            return traces
        first, second = [t for t in traces if node in (t.start, t.end)]
        if first.start == node:
            first = first.reversed()
        if second.end == node:
            second = second.reversed()
        rest = [t for t in traces if node not in (t.start, t.end)]
        traces = [*rest, Trace(first.start, second.end, first.pixels + second.pixels[1:])]


def pruned(line: np.ndarray, length: int) -> tuple[np.ndarray, list[Trace]]:
    """Drops dead ends shorter than length that branch off a crossing, until none is left."""
    line = line.copy()
    while True:
        nodes, traces = trace(line)
        degree = degrees(traces)
        spurs = [
            t
            for t in traces
            if len(t.pixels) < length
            and min(degree[t.start], degree[t.end]) == 1
            and max(degree[t.start], degree[t.end]) >= 3
        ]
        if not spurs:
            return nodes, joined(traces)
        for t in spurs:
            crossing = t.start if degree[t.start] >= 3 else t.end
            for p in t.pixels:
                if nodes[p] != crossing:
                    line[p] = False


def build(skeleton: Skeleton, prune: int) -> Graph:
    nodes, traces = pruned(skeleton.line, prune)
    degree = degrees(traces)
    frame = skeleton.frame
    centres = {n: frame.to_units(*np.argwhere(nodes == n).mean(axis=0)) for n in degree}
    by_position = sorted(degree, key=lambda n: (round(centres[n][1]), centres[n][0]))
    node_id = {n: f"n{i + 1}" for i, n in enumerate(by_position)}
    rank = {n: i for i, n in enumerate(by_position)}

    def point(p: Pixel) -> LinePoint:
        x, y = frame.to_units(*p)
        return round(x, 1), round(y, 1), round(skeleton.width(*p), 1)

    unnamed = []
    for t in traces:
        if rank[t.start] > rank[t.end]:
            t = t.reversed()
        pts = [point(p) for p in t.pixels]
        length = float(np.linalg.norm(np.diff(np.array(pts)[:, :2], axis=0), axis=1).sum())
        unnamed.append(Edge("", node_id[t.start], node_id[t.end], round(length, 1), pts))
    unnamed.sort(key=lambda e: (round(e.middle[1]), e.middle[0]))
    edges = [Edge(f"e{i + 1}", e.start, e.end, e.length, e.points) for i, e in enumerate(unnamed)]

    def kind(n: int) -> NodeKind:
        return "end" if degree[n] == 1 else "loop" if degree[n] == 2 else "crossing"

    return Graph(
        nodes=[
            Node(
                node_id[n],
                kind(n),
                round(centres[n][0], 1),
                round(centres[n][1], 1),
                [e.id for e in edges if node_id[n] in (e.start, e.end)],
            )
            for n in by_position
        ],
        edges=edges,
    )


def picture(outline: Outline, skeleton: Skeleton, graph: Graph) -> svg.Picture:
    drawing = svg.Picture(skeleton.frame.bounds(skeleton.ink.shape))
    drawing.ink(outline.path)
    for i, e in enumerate(graph.edges):
        drawing.line(e.points, svg.colour(i), 2)
    for i, e in enumerate(graph.edges):
        x, y, _ = e.middle
        drawing.label(x, y, e.id, svg.colour(i), 11)
    for n in graph.nodes:
        drawing.dot(n.x, n.y, svg.TEXT, 3.5, hollow=n.kind == "end")
        drawing.label(n.x + 9 * drawing.unit, n.y - 7 * drawing.unit, n.id, svg.TEXT, 8)
    return drawing


def run(project: Project) -> str:
    skeleton = Skeleton.load(project)
    graph = build(skeleton, project.graph.prune)
    graph.save(project)
    picture(Outline.load(project), skeleton, graph).save(project.out / "3-graph.svg")
    kinds = Counter(n.kind for n in graph.nodes)
    return f"{len(graph.edges)} edges; {kinds['end']} ends, {kinds['crossing']} crossings"
