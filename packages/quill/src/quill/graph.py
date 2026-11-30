"""Stage 3: the skeleton as a graph. Stroke ends and crossings are nodes, the lines between
them are edges.

Ids follow the position on the page, top to bottom then left to right, so they stay put when a
setting upstream changes a little.
"""

import math
from collections import Counter
from dataclasses import replace
from typing import cast

import numpy as np

from . import strands, svg
from .model import Graph, LinePoint, Node, NodeKind, Outline, Strand
from .project import Graph as GraphSettings
from .project import Project
from .report import Report
from .skeleton import Skeleton
from .trace import degrees, pruned


def build(skeleton: Skeleton, settings: GraphSettings) -> Graph:
    nodes, traces = pruned(skeleton.line, settings.prune)
    degree = degrees(traces)
    zones, found = strands.resolve(
        nodes,
        traces,
        degree,
        skeleton.distance,
        settings.zone,
        settings.reach,
        math.radians(settings.turn),
    )
    frame = skeleton.frame

    # ends and crossings get their ids together, by position
    places: list[tuple[str, int, tuple[float, float], float]] = [
        ("end", n, frame.to_units(*np.argwhere(nodes == n).mean(axis=0)), 0.0)
        for n, d in degree.items()
        if d == 1
    ]
    places += [
        ("crossing", i, frame.to_units(*z.centre), z.radius / frame.scale)
        for i, z in enumerate(zones)
    ]
    places.sort(key=lambda p: (round(p[2][1]), p[2][0]))
    place_id = {(kind, key): f"n{i + 1}" for i, (kind, key, _, _) in enumerate(places)}
    rank = {name: i for i, name in enumerate(place_id.values())}

    def place(zone: int | None, node: int | None) -> str | None:
        if zone is not None:
            return place_id["crossing", zone]
        if node is not None and degree[node] == 1:
            return place_id["end", node]
        return None

    unnamed = []
    for f in found:
        pts: list[LinePoint] = []
        for p, radius in zip(f.points, f.radii, strict=True):
            x, y = frame.to_units(*p)
            pts.append((round(x, 1), round(y, 1), round(2 * radius / frame.scale, 1)))
        start, end = place(f.start_zone, f.start_node), place(f.end_zone, f.end_node)
        bridges = f.bridges
        crossings = [
            (place_id["crossing", z], (a + b) // 2)
            for (a, b), z in zip(f.bridges, f.bridge_zones, strict=True)
        ]
        if not f.closed and start and end and rank[start] > rank[end]:
            last = len(pts) - 1
            pts.reverse()
            start, end = end, start
            bridges = [(last - b, last - a) for a, b in reversed(bridges)]
            crossings = [(node, last - i) for node, i in reversed(crossings)]
        length = float(np.linalg.norm(np.diff(np.array(pts)[:, :2], axis=0), axis=1).sum())
        unnamed.append(
            Strand(
                "",
                None if f.closed else start,
                None if f.closed else end,
                f.closed,
                round(length, 1),
                pts,
                bridges,
                crossings,
            )
        )
    unnamed.sort(key=lambda s: (round(s.middle[1]), s.middle[0]))
    return Graph(
        nodes=[
            Node(
                place_id[kind, key],
                cast(NodeKind, kind),
                round(x, 1),
                round(y, 1),
                round(radius, 1),
            )
            for kind, key, (x, y), radius in places
        ],
        strands=[replace(s, id=f"s{i + 1}") for i, s in enumerate(unnamed)],
    )


def picture(outline: Outline, skeleton: Skeleton, graph: Graph) -> svg.Picture:
    drawing = svg.Picture(skeleton.frame.bounds(skeleton.ink.shape))
    drawing.ink(outline.path)
    for n in graph.nodes:
        if n.kind == "crossing":
            drawing.circle(n.x, n.y, n.radius, svg.TEXT)
    for i, s in enumerate(graph.strands):
        # skeleton runs solid, bridges through crossings dashed
        cuts = sorted({0, len(s.points) - 1, *(i for b in s.bridges for i in b)})
        bridged = set(s.bridges)
        for a, b in zip(cuts, cuts[1:], strict=False):
            drawing.line(s.points[a : b + 1], svg.colour(i), 2, dashed=(a, b) in bridged)
    for i, s in enumerate(graph.strands):
        x, y, _ = s.middle
        drawing.label(x, y, s.id, svg.colour(i), 11)
    for n in graph.nodes:
        drawing.dot(n.x, n.y, svg.TEXT, 3.5 if n.kind == "end" else 2, hollow=n.kind == "end")
        drawing.label(n.x + 9 * drawing.unit, n.y - 7 * drawing.unit, n.id, svg.TEXT, 8)
    return drawing


def run(project: Project) -> Report:
    skeleton = Skeleton.load(project)
    graph = build(skeleton, project.graph)
    graph.save(project)
    picture(Outline.load(project), skeleton, graph).save(project.out / "3-graph.svg")
    kinds = Counter(n.kind for n in graph.nodes)
    return Report(
        f"{len(graph.strands)} strands; {kinds['end']} ends, {kinds['crossing']} crossings"
    )
