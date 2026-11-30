import json
from pathlib import Path

import pytest

from quill.project import Project, load

FONT = Path(__file__).resolve().parents[1] / "fonts" / "PinyonScript-Regular.ttf"


@pytest.fixture
def make_project(tmp_path: Path):
    """A project in a temporary folder, with the given settings on top of a working config."""

    def make(**config) -> Project:
        (tmp_path / "project.json").write_text(
            json.dumps({"font": str(FONT), "text": "Es", **config})
        )
        project = load(str(tmp_path))
        project.out.mkdir(exist_ok=True)
        return project

    return make
