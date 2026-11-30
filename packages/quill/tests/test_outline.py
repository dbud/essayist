import numpy as np
import pytest

from quill.errors import QuillError
from quill.model import Outline
from quill.outline import bezier, outline
from quill.skeleton import rasterize


def test_bezier_ends_at_its_end_points():
    controls = [(0.0, 0.0), (5.0, 10.0), (10.0, 0.0)]
    assert bezier(controls, 0) == (0, 0)
    assert bezier(controls, 1) == (10, 0)
    assert bezier(controls, 0.5) == (5, 5)


def test_the_text_is_shaped_into_contours(make_project):
    result = outline(make_project())
    assert [c.id for c in result.contours] == ["c1", "c2", "c3", "c4", "c5"]
    assert result.units_per_em == 2048
    left, top, width, height = result.bounds
    for c in result.contours:
        for x, y in c.points:
            assert left <= x <= left + width and top <= y <= top + height


def test_a_character_missing_from_the_font_is_reported(make_project):
    with pytest.raises(QuillError, match='has no glyph for "★"'):
        outline(make_project(text="E★"))


def test_inner_contours_cut_holes(make_project):
    project = make_project(text="o")
    result = outline(project)
    assert len(result.contours) == 2
    ink, frame = rasterize(result, project)
    # the middle of the o is empty, its sides are ink
    middle = [int(np.mean([y for c in result.contours for _, y in c.points]) - frame.y)]
    row = ink[middle[0]]
    assert row.any() and not row[len(row) // 2]


def test_the_outline_survives_a_round_trip(make_project):
    project = make_project()
    result = outline(project)
    result.save(project)
    assert Outline.load(project) == result
