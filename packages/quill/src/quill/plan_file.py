"""Reads plan.quill: the pen strokes, written as the strands they follow.

    # a comment
    stroke E: s1
    stroke s: s2~ > s2 to n5 > s4

A stroke is a name and its steps, joined by ">". A step follows a strand: forwards, or backwards
with "~", and from the start of the strand to its end unless "from" and "to" name the nodes on
it where the pen joins and leaves it.
"""

import re
from dataclasses import dataclass

from .errors import QuillError

STROKE = re.compile(r"stroke\s+(?P<name>\w+)\s*:\s*(?P<steps>.*)")
STEP = re.compile(
    r"(?P<strand>s\d+)(?P<reversed>~)?(?:\s+from\s+(?P<start>n\d+))?(?:\s+to\s+(?P<end>n\d+))?"
)


@dataclass(frozen=True)
class StepText:
    strand: str
    reversed: bool
    start: str | None
    end: str | None

    def __str__(self) -> str:
        text = self.strand + ("~" if self.reversed else "")
        if self.start:
            text += f" from {self.start}"
        if self.end:
            text += f" to {self.end}"
        return text


@dataclass(frozen=True)
class StrokeText:
    name: str
    steps: list[StepText]
    # where it was written, for messages: "plan.quill:3"
    origin: str

    def __str__(self) -> str:
        return f"stroke {self.name}: " + " > ".join(str(s) for s in self.steps)


def parse(text: str, source: str) -> list[StrokeText]:
    strokes = []
    for number, line in enumerate(text.splitlines(), start=1):
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        origin = f"{source}:{number}"
        stroke = STROKE.fullmatch(line)
        if stroke is None:
            raise QuillError(f'{origin}: expected "stroke <name>: <steps>", found "{line}"')
        steps = []
        for part in stroke["steps"].split(">"):
            step = STEP.fullmatch(part.strip())
            if step is None:
                raise QuillError(
                    f'{origin}: "{part.strip()}" is not a step; a step looks like'
                    + ' "s2", "s2~", "s2 to n5" or "s2~ from n5 to n3"'
                )
            steps.append(
                StepText(step["strand"], bool(step["reversed"]), step["start"], step["end"])
            )
        strokes.append(StrokeText(stroke["name"], steps, origin))
    if not strokes:
        raise QuillError(f"{source} has no strokes")
    return strokes
