import json

import pytest

from quill.errors import QuillError
from quill.project import load


def test_settings_have_defaults(make_project):
    project = make_project()
    assert project.text == "Es"
    assert project.graph.prune == 20


def test_an_unknown_setting_names_the_known_ones(make_project):
    with pytest.raises(QuillError, match=r'unknown settings in "graph": prunes; known ones are'):
        make_project(graph={"prunes": 5})


def test_a_missing_font_is_reported(make_project):
    with pytest.raises(QuillError, match="does not exist"):
        make_project(font="nowhere.ttf")


def test_a_missing_project_is_reported(tmp_path):
    with pytest.raises(QuillError, match="no project"):
        load(str(tmp_path / "nothing"))


def test_broken_json_is_reported(tmp_path):
    (tmp_path / "project.json").write_text(json.dumps({"font": "x"})[:-1])
    with pytest.raises(QuillError, match="not valid JSON"):
        load(str(tmp_path))
