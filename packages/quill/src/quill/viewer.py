"""Writes out/index.html: every stage with its picture, its data and what it does."""

from html import escape

from .project import Project
from .stages import stages_for

PAGE = """<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>quill: {name}</title>
<style>
  body {{ font: 15px/1.5 system-ui, sans-serif; margin: 0 auto; padding: 24px; max-width: 1400px;
    color: #202020; background: #f4f4f2; }}
  main {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 600px), 1fr));
    gap: 24px; }}
  section {{ background: white; border-radius: 12px; padding: 16px 20px; }}
  h2 {{ margin: 0 0 4px; font-size: 17px; }}
  p {{ margin: 0 0 12px; color: #555; }}
  img {{ width: 100%; display: block; }}
  @media print {{ body {{ -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
    section {{ break-inside: avoid; }} }}
</style>
<main>
{cards}
</main>
"""

CARD = """<section>
  <h2>{number}. {title}</h2>
  <p>{about}{data}</p>
  <a href="{stem}.svg"><img src="{stem}.svg" alt="{title}"></a>
{more}</section>"""

MORE = """  <p>{about}</p>
  <a href="{stem}.svg"><img src="{stem}.svg" alt="{about}"></a>
"""


def run(project: Project) -> None:
    cards = [
        CARD.format(
            number=i + 1,
            title=escape(stage.title),
            about=escape(stage.about),
            stem=stage.stem,
            data=(
                f' <a href="{stage.stem}.json">{stage.stem}.json</a>'
                if (project.out / f"{stage.stem}.json").exists()
                else ""
            ),
            more="".join(
                MORE.format(stem=stem, about=escape(about))
                for stem, about in stage.more
                if (project.out / f"{stem}.svg").exists()
            ),
        )
        for i, stage in enumerate(stages_for(project))
        if (project.out / f"{stage.stem}.svg").exists()
    ]
    page = PAGE.format(name=escape(project.name), cards="\n".join(cards))
    (project.out / "index.html").write_text(page)
