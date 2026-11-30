import pytest

from quill.errors import QuillError
from quill.model import Graph, Node, Strand
from quill.plan import missed, resolve, suggest, walk, warnings
from quill.plan_file import StepText, parse


def line(x0: float, x1: float, y: float = 0) -> list[tuple[float, float, float]]:
    step = 1 if x1 > x0 else -1
    return [(float(x), y, 4.0) for x in range(int(x0), int(x1) + step, step)]


@pytest.fixture
def graph() -> Graph:
    """A stroke from n1 to n3 through a crossing n2, where a branch leaves for n4."""
    return Graph(
        nodes=[
            Node("n1", "end", 0, 0, 0),
            Node("n2", "crossing", 50, 0, 6),
            Node("n3", "end", 100, 0, 0),
            Node("n4", "end", 50, 60, 0),
        ],
        strands=[
            Strand("s1", "n1", "n3", False, 100, line(0, 100), [(48, 52)], [("n2", 50)]),
            Strand("s2", "n2", "n4", False, 60, [(50.0, float(y), 4.0) for y in range(61)], [], []),
        ],
    )


def test_parse_reads_steps_and_skips_comments():
    strokes = parse("# the plan\nstroke a: s1 > s2~ from n4 to n2  # back up\n\n", "p")
    assert len(strokes) == 1
    assert strokes[0].name == "a"
    assert strokes[0].origin == "p:2"
    assert strokes[0].steps == [StepText("s1", False, None, None), StepText("s2", True, "n4", "n2")]


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("strok a: s1", r'p:1: expected "stroke <name>: <steps>"'),
        ("stroke a: s1 > e2", r'p:1: "e2" is not a step'),
        ("# nothing\n", "p has no strokes"),
    ],
)
def test_parse_reports_where_it_fails(text, message):
    with pytest.raises(QuillError, match=message):
        parse(text, "p")


def test_a_stroke_can_leave_a_strand_where_another_branches_off(graph):
    strokes, drawn = resolve(parse("stroke a: s1 to n2 > s2", "p"), graph)
    stroke = strokes[0]
    assert [(s.strand, s.start, s.end) for s in stroke.steps] == [("s1", 0, 50), ("s2", 0, 60)]
    assert stroke.points[50] == (50.0, 0.0, 4.0)
    assert stroke.points[-1] == (50.0, 60.0, 4.0)
    assert drawn["s1"] == set(range(51))


def test_a_step_can_go_backwards_part_of_the_way(graph):
    strokes, _ = resolve(parse("stroke a: s1~ to n2", "p"), graph)
    step = strokes[0].steps[0]
    assert (step.start, step.end, step.start_node, step.end_node) == (100, 50, "n3", "n2")
    assert strokes[0].points[0][0] == 100


def test_a_gap_between_steps_is_reported(graph):
    with pytest.raises(QuillError, match=r"p:1: s2 starts at n2, but the pen is at n3"):
        resolve(parse("stroke a: s1 > s2", "p"), graph)


def test_a_node_off_the_strand_is_reported(graph):
    with pytest.raises(QuillError, match=r"n4 is not on s1, which meets n1, n2, n3"):
        resolve(parse("stroke a: s1 to n4", "p"), graph)


def test_an_unknown_strand_is_reported(graph):
    with pytest.raises(QuillError, match="there is no strand s9"):
        resolve(parse("stroke a: s9", "p"), graph)


def test_parts_no_stroke_draws_are_warned_about(graph):
    _, drawn = resolve(parse("stroke a: s1 to n2", "p"), graph)
    found = warnings(missed(graph, drawn), drawn)
    assert found[0].startswith("s1: 49 units around (76, 0)")
    assert found[1] == "no stroke draws s2"


def test_the_suggested_plan_puts_a_branch_after_the_strand_it_leaves(graph):
    lines = [line for line in suggest(graph).splitlines() if line.startswith("stroke")]
    assert lines == ["stroke 1: s1", "stroke 2: s2"]


def test_a_closed_strand_is_walked_all_the_way_round():
    ring = Strand("s1", None, None, True, 8, line(0, 7), [], [("n1", 3)])
    assert walk(ring, 3, 3, reversed=False) == [3, 4, 5, 6, 7, 0, 1, 2, 3]
    assert walk(ring, 3, 1, reversed=True) == [3, 2, 1]
