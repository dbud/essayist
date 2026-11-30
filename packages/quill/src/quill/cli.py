"""quill <project>: runs every stage of a project and writes its out/ folder."""

import argparse
import sys
import time

from . import viewer
from .errors import QuillError
from .project import load
from .stages import STAGES


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="quill", description=__doc__)
    parser.add_argument("project", help="a folder under projects/, or a path to a project folder")
    args = parser.parse_args(argv)

    try:
        project = load(args.project)
        project.out.mkdir(exist_ok=True)
        for stage in STAGES:
            started = time.perf_counter()
            summary = stage.run(project)
            print(f"{stage.name:>10}  {summary}  ({time.perf_counter() - started:.1f}s)")
        viewer.run(project)
    except QuillError as error:
        sys.exit(f"quill: {error}")
    print(f"\n{project.out / 'index.html'}")
