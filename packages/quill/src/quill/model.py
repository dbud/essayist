"""The data that stages hand to each other, and how it is written to out/.

Coordinates are in font units with y going down, as in SVG.
"""

import json
from dataclasses import asdict, dataclass
from typing import Literal, Self

from .errors import QuillError
from .project import Project

Bounds = tuple[float, float, float, float]
# a point of a centre line: x, y, and the width of the stroke there
LinePoint = tuple[float, float, float]


def write(project: Project, name: str, data: object) -> None:
    (project.out / name).write_text(json.dumps(data))


def read(project: Project, name: str) -> dict:
    path = project.out / name
    if not path.exists():
        raise QuillError(f"{path} is missing; run the earlier stages first")
    return json.loads(path.read_text())


@dataclass(frozen=True)
class Contour:
    id: str
    d: str
    points: list[tuple[float, float]]
    # which glyph of the text the contour belongs to, counting from 0
    glyph: int = 0


@dataclass(frozen=True)
class Outline:
    FILE = "1-outline.json"

    text: str
    font: str
    units_per_em: int
    bounds: Bounds
    contours: list[Contour]

    @property
    def path(self) -> str:
        """All contours as a single path, to be filled nonzero: each glyph's holes wind the other
        way and cut holes, and where glyphs overlap their ink adds up."""
        return "".join(c.d for c in self.contours)

    def save(self, project: Project) -> None:
        write(project, self.FILE, asdict(self))

    @classmethod
    def load(cls, project: Project) -> Self:
        data = read(project, cls.FILE)
        return cls(
            text=data["text"],
            font=data["font"],
            units_per_em=data["units_per_em"],
            bounds=tuple(data["bounds"]),
            contours=[
                Contour(c["id"], c["d"], [(x, y) for x, y in c["points"]], c.get("glyph", 0))
                for c in data["contours"]
            ],
        )


NodeKind = Literal["end", "crossing"]


@dataclass(frozen=True)
class Node:
    """A stroke end, or a crossing with the zone around it where the skeleton is not trusted."""

    id: str
    kind: NodeKind
    x: float
    y: float
    radius: float


@dataclass(frozen=True)
class Strand:
    """A continuous curve: the skeleton between crossings, joined through each crossing to the
    edge that carries on most straight."""

    id: str
    # a stroke end, or the crossing it branches off; neither for a closed strand
    start: str | None
    end: str | None
    closed: bool
    length: float
    points: list[LinePoint]
    # index ranges of the points curved through crossings rather than taken from the skeleton
    bridges: list[tuple[int, int]]
    # the crossings it passes through, each with the index of its point in the middle there
    crossings: list[tuple[str, int]]

    @property
    def middle(self) -> LinePoint:
        return self.points[len(self.points) // 2]

    def places(self) -> dict[str, list[int]]:
        """The point indexes of each node on the strand: its ends and the crossings it passes,
        which a strand that crosses itself passes twice."""
        found: dict[str, list[int]] = {}
        if self.start is not None:
            found.setdefault(self.start, []).append(0)
        for node, i in self.crossings:
            found.setdefault(node, []).append(i)
        if self.end is not None:
            found.setdefault(self.end, []).append(len(self.points) - 1)
        return found


@dataclass(frozen=True)
class Graph:
    FILE = "3-graph.json"

    nodes: list[Node]
    strands: list[Strand]

    def strand(self, id: str) -> Strand | None:
        return next((s for s in self.strands if s.id == id), None)

    def save(self, project: Project) -> None:
        write(project, self.FILE, asdict(self))

    @classmethod
    def load(cls, project: Project) -> Self:
        data = read(project, cls.FILE)
        return cls(
            nodes=[Node(**n) for n in data["nodes"]],
            strands=[
                Strand(
                    s["id"],
                    s["start"],
                    s["end"],
                    s["closed"],
                    s["length"],
                    [tuple(p) for p in s["points"]],
                    [tuple(b) for b in s["bridges"]],
                    [tuple(c) for c in s["crossings"]],
                )
                for s in data["strands"]
            ],
        )


@dataclass(frozen=True)
class Step:
    """A part of a stroke that follows a strand, between two of its point indexes. Going
    backwards, the end index is below the start."""

    strand: str
    reversed: bool
    start: int
    end: int
    start_node: str
    end_node: str


@dataclass(frozen=True)
class Stroke:
    name: str
    steps: list[Step]
    # the path of the pen: the points of the steps one after the other
    points: list[LinePoint]
    length: float


@dataclass(frozen=True)
class Plan:
    FILE = "4-plan.json"

    strokes: list[Stroke]
    # parts of the letters no stroke draws
    warnings: list[str]

    def save(self, project: Project) -> None:
        write(project, self.FILE, asdict(self))

    @classmethod
    def load(cls, project: Project) -> Self:
        data = read(project, cls.FILE)
        return cls(
            strokes=[
                Stroke(
                    s["name"],
                    [Step(**step) for step in s["steps"]],
                    [tuple(p) for p in s["points"]],
                    s["length"],
                )
                for s in data["strokes"]
            ],
            warnings=data["warnings"],
        )
