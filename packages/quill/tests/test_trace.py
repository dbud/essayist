import numpy as np
from skimage.morphology import skeletonize

from quill.trace import degrees, pruned, trace


def canvas() -> np.ndarray:
    return np.zeros((40, 40), bool)


def test_a_cross_has_a_crossing_and_four_ends():
    line = canvas()
    line[20, 5:35] = True
    line[5:35, 20] = True
    _, traces = trace(line)
    assert len(traces) == 4
    assert sorted(degrees(traces).values()) == [1, 1, 1, 1, 4]


def test_a_ring_gets_a_node_of_its_own():
    rows, cols = np.mgrid[:40, :40]
    radius = np.hypot(rows - 20, cols - 20)
    _, traces = trace(skeletonize((radius > 10) & (radius < 15)))
    assert len(traces) == 1
    assert traces[0].start == traces[0].end


def test_a_short_dead_end_is_pruned_and_the_line_joined():
    line = canvas()
    line[20, 2:38] = True
    line[15:20, 20] = True
    _, traces = pruned(line, length=10)
    assert len(traces) == 1
    assert sorted(degrees(traces).values()) == [1, 1]


def test_a_long_branch_stays():
    line = canvas()
    line[20, 2:38] = True
    line[2:20, 20] = True
    _, traces = pruned(line, length=10)
    assert len(traces) == 3
