# quill

Turns letters of a font into pen strokes that can be animated: the ink is revealed along the path a
pen would take, so the letters appear as if written.

## Running

The package is Python, managed by [uv](https://docs.astral.sh/uv/). uv installs the Python version
and the dependencies on the first run, so there is nothing to set up.

```sh
pnpm quill es                  # from the repo root
uv run quill es                # from packages/quill
```

`es` is a project folder under `projects/`. Every stage writes its data and a picture into
`projects/es/out/`; open `out/index.html` to see them all.

## A project

```
projects/es/
  project.json    the font, the text and the settings of the stages
  plan.quill      the pen strokes, written by hand
  out/            written by the pipeline, not committed
```

## Stages

1. **outline**: the outlines of the text, shaped by HarfBuzz, so kerning and contextual forms of
   the font apply.
2. **skeleton**: the filled letters as an image, thinned to a line down the middle of every
   stroke, with the width of the stroke at every point of the line.
3. **graph**: the skeleton as strands, the continuous curves a reader sees. Near a crossing the
   skeleton bends towards the corners of the ink, or splits into two forks joined by a short link,
   so each crossing gets a zone; the arms leaving it are paired by how straight they carry on, and
   joined by a smooth curve. Ids follow the position on the page, so they stay put when a setting
   changes a little.
4. **plan**: the pen strokes from `plan.quill`, checked against the strands and laid out as the
   path of the pen. Parts of the letters no stroke draws are reported as warnings.

## The plan

`plan.quill` names the strands the pen follows, in order, using the ids in `out/3-graph.svg`:

```
# the E is a single strand; the s goes up the hairline into the teardrop,
# back down to n5 where the stem branches off, and along the stem
stroke E: s1
stroke s: s2~ > s2 to n5 > s4
stroke flick: s3~
```

A stroke is a name and its steps, joined by `>`. A step follows a strand forwards, or backwards
with `~`, from one end to the other unless `from` and `to` name the nodes on it where the pen joins
and leaves it: a stroke end, or a crossing the strand passes. Each step has to start where the one
before ended.

Without a `plan.quill`, the plan stage uses a suggested plan, a stroke for every strand, and writes
it to `out/plan.suggested.quill` as a start for editing.

## Code

- `cli.py` runs the stages listed in `stages.py`, then writes the viewer page (`viewer.py`).
- Each stage is a module with a `run(project)`: `outline.py`, `skeleton.py`, `graph.py`,
  `plan.py`.
- `trace.py` follows the skeleton from node to node; `strands.py` resolves the crossings.
- `plan_file.py` reads `plan.quill`; `plan.py` checks it and lays out the strokes.
- `model.py` holds the data stages hand to each other, and reads and writes it in `out/`.
- `svg.py` draws the pictures; `project.py` loads and checks `project.json`.
- A problem with the input raises `QuillError`, which the command prints without a traceback.

## Checks

```sh
uv run ruff check . && uv run ruff format --check .
uv run basedpyright
uv run pytest
```

## Font

Pinyon Script, under the SIL Open Font License; see `fonts/OFL.txt`.
