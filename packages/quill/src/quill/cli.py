"""quill <project>: runs every stage of a project and writes its out/ folder."""

import argparse
import sys

from .errors import QuillError
from .project import load
from .runner import run_project


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="quill", description=__doc__)
    parser.add_argument("project", help="a folder under projects/, or a path to a project folder")
    args = parser.parse_args(argv)

    try:
        project = load(args.project)
        run_project(project)
    except QuillError as error:
        sys.exit(f"quill: {error}")
    print(f"\n{project.out / 'index.html'}")
