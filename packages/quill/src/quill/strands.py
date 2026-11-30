"""Strokes through crossings: where strokes cross, the skeleton bends towards the corners of the
blob of ink they share, and often splits into two forks joined by a short link. Near a crossing
the skeleton can't be trusted, so each crossing gets a zone, the line is cut where it enters the
zone, and the arms that carry on most straight are paired and joined by a smooth curve. Edges
joined like that form strands: the continuous curves a reader sees.

Everything here works in pixels: points are (row, col) arrays.
"""

import math
from dataclasses import dataclass, field

import numpy as np

from .trace import Trace

Vector = np.ndarray


@dataclass
class Zone:
    nodes: set[int]
    centre: Vector
    radius: float

    def contains(self, p: tuple[int, int]) -> bool:
        return bool(np.hypot(p[0] - self.centre[0], p[1] - self.centre[1]) < self.radius)


@dataclass
class Arm:
    """Where a trace leaves a zone: the trace, which of its ends, and the first pixel outside."""

    trace: int
    at_start: bool
    zone: int
    cut: int
    point: Vector
    # unit vector pointing into the zone, along the line
    inward: Vector
    width: float


@dataclass
class Piece:
    """The part of a trace that is kept, and what each of its ends connects to."""

    pixels: list[tuple[int, int]]
    # the node labels at its two ends, as traced
    start_node: int
    end_node: int
    # a paired arm, the index of a zone the piece branches off, or None at a stroke end
    start_arm: int | None = None
    end_arm: int | None = None
    start_zone: int | None = None
    end_zone: int | None = None
    # a closed loop on its own, away from any crossing
    ring: bool = False


@dataclass
class PixelStrand:
    points: list[Vector] = field(default_factory=list)
    # half the width of the stroke at each point, in pixels
    radii: list[float] = field(default_factory=list)
    # index ranges of points interpolated through crossings, both ends included
    bridges: list[tuple[int, int]] = field(default_factory=list)
    # the zone each bridge goes through
    bridge_zones: list[int] = field(default_factory=list)
    start_zone: int | None = None
    end_zone: int | None = None
    # the stroke end a strand starts or ends at, by its node label
    start_node: int | None = None
    end_node: int | None = None
    closed: bool = False


def covering(parts: list[Zone]) -> Zone:
    """One zone over several: around their middle, wide enough to hold them all."""
    centre = np.mean([z.centre for z in parts], axis=0)
    radius = max(float(np.linalg.norm(z.centre - centre)) + z.radius for z in parts)
    return Zone({n for z in parts for n in z.nodes}, centre, radius)


def zone_arms(zone: Zone, traces: list[Trace], distance: np.ndarray, reach: float) -> list[Arm]:
    found = []
    for i, t in enumerate(traces):
        for at_start, node in ((True, t.start), (False, t.end)):
            if node in zone.nodes:
                a = arm(t, i, at_start, 0, zone, distance, reach)
                if a is not None:
                    found.append(a)
    return found


# zones kept apart leave this much of the gap between them outside both
GAP = 0.2


def separated(zones: list[Zone]) -> list[Zone]:
    """Shrinks zones that overlap, so the stroke between two crossings keeps some skeleton."""
    radii = [z.radius for z in zones]
    for i, a in enumerate(zones):
        for j in range(i + 1, len(zones)):
            b = zones[j]
            gap = float(np.linalg.norm(a.centre - b.centre))
            if radii[i] + radii[j] > (1 - GAP) * gap:
                scale = (1 - GAP) * gap / (radii[i] + radii[j])
                radii[i] *= scale
                radii[j] *= scale
    return [Zone(z.nodes, z.centre, r) for z, r in zip(zones, radii, strict=True)]


def find_zones(
    nodes: np.ndarray,
    traces: list[Trace],
    distance: np.ndarray,
    crossings: list[int],
    size: float,
    reach: float,
    max_turn: float,
) -> list[Zone]:
    """A zone around each crossing node, size times as wide as the stroke there.

    Where strokes cross at a shallow angle, the skeleton splits the crossing into two forks
    joined by a short link, and each fork alone leaves an arm without a partner. Neighbouring
    zones merge whenever that leaves fewer arms unpaired."""

    def unpaired(zone: Zone) -> int:
        arms = zone_arms(zone, traces, distance, reach)
        return len(arms) - 2 * len(pairs(list(range(len(arms))), arms, max_turn))

    groups: list[list[Zone]] = []
    for n in crossings:
        pixels = np.argwhere(nodes == n)
        radius = size * float(max(distance[r, c] for r, c in pixels))
        groups.append([Zone({n}, pixels.mean(axis=0), radius)])

    def group_of(node: int) -> int | None:
        return next((i for i, g in enumerate(groups) if any(node in z.nodes for z in g)), None)

    while True:
        best: tuple[int, int, int] | None = None
        for t in traces:
            a, b = group_of(t.start), group_of(t.end)
            if a is None or b is None or a == b:
                continue
            this, that = covering(groups[a]), covering(groups[b])
            if len(t.pixels) > 2 * (this.radius + that.radius):
                continue
            gain = unpaired(this) + unpaired(that) - unpaired(covering(groups[a] + groups[b]))
            if gain > 0 and (best is None or gain > best[0]):
                best = (gain, a, b)
        if best is None:
            return separated([covering(g) for g in groups])
        _, a, b = best
        groups[a] += groups[b]
        del groups[b]


def arm(
    trace: Trace,
    index: int,
    at_start: bool,
    zone_index: int,
    zone: Zone,
    distance: np.ndarray,
    reach: float,
) -> Arm | None:
    """The arm of a trace at one of its ends, or None if the trace never leaves the zone."""
    pixels = trace.pixels if at_start else trace.pixels[::-1]
    cut = next((k for k, p in enumerate(pixels) if not zone.contains(p)), None)
    if cut is None:
        return None
    point = np.array(pixels[cut], float)
    width = 2 * float(distance[pixels[cut]])
    # the direction is read further along, where the line is no longer bent by the crossing
    travelled, far = 0.0, point
    for p in pixels[cut + 1 :]:
        q = np.array(p, float)
        travelled += float(np.linalg.norm(q - far))
        far = q
        if travelled >= reach * width:
            break
    inward = point - far
    length = float(np.linalg.norm(inward))
    if length == 0:
        inward = zone.centre - point
        length = float(np.linalg.norm(inward)) or 1.0
    return Arm(index, at_start, zone_index, cut, point, inward / length, width)


def turn(a: Arm, b: Arm) -> float:
    """The angle the line turns by, coming in along a and going out along b."""
    return math.acos(float(np.clip(np.dot(a.inward, -b.inward), -1, 1)))


def pairs(arms: list[int], all_arms: list[Arm], max_turn: float) -> list[tuple[int, int]]:
    """The pairing of the arms with the most pairs, then the least turning in total. Arms that
    would turn more than max_turn stay unpaired."""
    best: tuple[int, float, list[tuple[int, int]]] = (0, 0.0, [])

    def search(rest: list[int], chosen: list[tuple[int, int]], cost: float) -> None:
        nonlocal best
        if not rest:
            if (len(chosen), -cost) > (best[0], -best[1]):
                best = (len(chosen), cost, list(chosen))
            return
        first, others = rest[0], rest[1:]
        search(others, chosen, cost)
        for k, other in enumerate(others):
            angle = turn(all_arms[first], all_arms[other])
            if angle <= max_turn:
                search(others[:k] + others[k + 1 :], [*chosen, (first, other)], cost + angle)

    search(arms, [], 0.0)
    return best[2]


def bridge(a: Arm, b: Arm) -> tuple[list[Vector], list[float]]:
    """A cubic curve from the cut of a to the cut of b, tangent to both, ends left out."""
    distance = float(np.linalg.norm(b.point - a.point))
    handle = distance / 3
    controls = [a.point, a.point + a.inward * handle, b.point + b.inward * handle, b.point]
    steps = max(2, math.ceil(distance))
    points, radii = [], []
    for i in range(1, steps):
        t = i / steps
        points.append(
            (1 - t) ** 3 * controls[0]
            + 3 * (1 - t) ** 2 * t * controls[1]
            + 3 * (1 - t) * t**2 * controls[2]
            + t**3 * controls[3]
        )
        radii.append(((1 - t) * a.width + t * b.width) / 2)
    return points, radii


def resolve(
    nodes: np.ndarray,
    traces: list[Trace],
    degree: dict[int, int],
    distance: np.ndarray,
    size: float,
    reach: float,
    max_turn: float,
) -> tuple[list[Zone], list[PixelStrand]]:
    crossings = [n for n, d in degree.items() if d >= 3]
    zones = find_zones(nodes, traces, distance, crossings, size, reach, max_turn)
    zone_of = {n: i for i, z in enumerate(zones) for n in z.nodes}

    arms: list[Arm] = []
    for i, t in enumerate(traces):
        for at_start, node in ((True, t.start), (False, t.end)):
            if node in zone_of:
                z = zone_of[node]
                found = arm(t, i, at_start, z, zones[z], distance, reach)
                if found is not None:
                    arms.append(found)

    partner: dict[int, int] = {}
    for z in range(len(zones)):
        here = [k for k, a in enumerate(arms) if a.zone == z]
        for a, b in pairs(here, arms, max_turn):
            partner[a], partner[b] = b, a

    arm_at = {(a.trace, a.at_start): k for k, a in enumerate(arms)}
    pieces = []
    piece_of: dict[int, int] = {}
    for i, t in enumerate(traces):
        start_arm, end_arm = arm_at.get((i, True)), arm_at.get((i, False))
        if (t.start in zone_of or t.end in zone_of) and start_arm is None and end_arm is None:
            # a link between the forks of a crossing, inside its zone
            continue
        first = arms[start_arm].cut if start_arm in partner else 0
        last = len(t.pixels) - (arms[end_arm].cut if end_arm in partner else 0)
        piece = Piece(
            t.pixels[first:last],
            t.start,
            t.end,
            start_arm if start_arm in partner else None,
            end_arm if end_arm in partner else None,
            zone_of.get(t.start) if start_arm not in partner else None,
            zone_of.get(t.end) if end_arm not in partner else None,
            ring=t.start == t.end and t.start not in zone_of,
        )
        for k in (start_arm, end_arm):
            if k is not None:
                piece_of[k] = len(pieces)
        pieces.append(piece)

    return zones, assemble(pieces, piece_of, arms, partner, distance)


def assemble(
    pieces: list[Piece],
    piece_of: dict[int, int],
    arms: list[Arm],
    partner: dict[int, int],
    distance: np.ndarray,
) -> list[PixelStrand]:
    """Walks from piece to piece through the bridges of paired arms."""
    used: set[int] = set()

    def walk(first: int, forwards: bool) -> PixelStrand:
        strand = PixelStrand()
        index, ahead = first, forwards
        piece = pieces[index]
        strand.start_zone = piece.start_zone if ahead else piece.end_zone
        strand.start_node = piece.start_node if ahead else piece.end_node
        while True:
            used.add(index)
            piece = pieces[index]
            pixels = piece.pixels if ahead else piece.pixels[::-1]
            strand.points += [np.array(p, float) for p in pixels]
            strand.radii += [float(distance[p]) for p in pixels]
            leaving = piece.end_arm if ahead else piece.start_arm
            if leaving is None:
                strand.end_zone = piece.end_zone if ahead else piece.start_zone
                strand.end_node = piece.end_node if ahead else piece.start_node
                return strand
            entering = partner[leaving]
            points, radii = bridge(arms[leaving], arms[entering])
            start = len(strand.points) - 1
            strand.points += points
            strand.radii += radii
            strand.bridges.append((start, len(strand.points)))
            strand.bridge_zones.append(arms[leaving].zone)
            index = piece_of[entering]
            if index in used:
                # back where it started: the strand is a closed loop through crossings
                strand.closed = True
                return strand
            ahead = arms[entering].at_start

    strands = []
    for i, piece in enumerate(pieces):
        if i in used:
            continue
        if piece.ring:
            strand = walk(i, True)
            strand.closed = True
            strands.append(strand)
        elif piece.start_arm is None:
            strands.append(walk(i, True))
        elif piece.end_arm is None:
            strands.append(walk(i, False))
    for i in range(len(pieces)):
        if i not in used:
            strands.append(walk(i, True))
    return strands
