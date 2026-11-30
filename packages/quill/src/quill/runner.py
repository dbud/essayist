"""Runs the stages of a project, writes its out/ folder and its viewer page."""

import time
from collections.abc import Callable

from . import viewer
from .project import Project
from .stages import stages_for


def run_project(project: Project, say: Callable[[str], None] = print) -> None:
    project.out.mkdir(exist_ok=True)
    for stage in stages_for(project):
        started = time.perf_counter()
        report = stage.run(project)
        say(f"{stage.name:>10}  {report.summary}  ({time.perf_counter() - started:.1f}s)")
        for warning in report.warnings:
            say(f"{'':>10}  warning: {warning}")
    viewer.run(project)
