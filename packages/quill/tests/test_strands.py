import math
from collections.abc import Sequence

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from skimage.morphology import skeletonize

from quill.graph import build
from quill.project import Graph as Settings
from quill.skeleton import Frame, Skeleton, as_mask

Line = Sequence[tuple[float, float]]


def drawn(*lines: Line, width: int = 24, size: int = 400) -> Skeleton:
    """A skeleton of thick lines drawn on an empty image, one font unit to a pixel."""
    picture = Image.new("1", (size, size))
    pen = ImageDraw.Draw(picture)
    for line in lines:
        pen.line(line, fill=1, width=width, joint="curve")
        for x, y in (line[0], line[-1]):
            pen.ellipse((x - width / 2, y - width / 2, x + width / 2, y + width / 2), fill=1)
    ink = as_mask(picture)
    distance = np.asarray(ndimage.distance_transform_edt(ink))
    return Skeleton(ink, skeletonize(ink), distance, Frame(0, 0, 1))


def heading(points: list) -> float:
    (x0, y0, _), (x1, y1, _) = points[0], points[-1]
    return math.degrees(math.atan2(y1 - y0, x1 - x0)) % 180


def test_strokes_crossing_at_a_shallow_angle_stay_two_straight_strands():
    graph = build(drawn([(20, 150), (380, 250)], [(20, 250), (380, 150)]), Settings())
    assert len(graph.strands) == 2
    assert sorted(n.kind for n in graph.nodes) == ["crossing", "end", "end", "end", "end"]
    for strand in graph.strands:
        assert strand.bridges
        # each runs corner to corner, not into the other stroke
        xs = [x for x, _, _ in strand.points]
        assert min(xs) < 40 and max(xs) > 360


def test_a_branch_ends_at_the_stroke_it_leaves():
    graph = build(drawn([(200, 20), (200, 380)], [(200, 200), (380, 200)]), Settings())
    assert len(graph.strands) == 2
    crossing = next(n.id for n in graph.nodes if n.kind == "crossing")
    upright = next(s for s in graph.strands if abs(heading(s.points) - 90) < 10)
    branch = next(s for s in graph.strands if s is not upright)
    assert upright.start != crossing and upright.end != crossing
    assert crossing in (branch.start, branch.end)


def test_a_line_through_its_own_loop_is_a_single_strand():
    loop = [(20, 300), (200, 200), (300, 100), (200, 40), (120, 100), (200, 200), (380, 300)]
    graph = build(drawn(loop), Settings())
    assert len(graph.strands) == 1
    assert not graph.strands[0].closed
