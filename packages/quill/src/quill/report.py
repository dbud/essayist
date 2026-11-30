from dataclasses import dataclass, field


@dataclass(frozen=True)
class Report:
    """What a stage tells the user: a line about its result, and anything to look into."""

    summary: str
    warnings: list[str] = field(default_factory=list)
