# quill

Turns letters of a font into pen strokes that can be animated: it finds the smooth path and the nib
of a pen that would have written the letters, so the app can paint them as if being written.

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
5. **pen**: the strokes as a pen draws them, to start the fit from. A stroke is a chain of smooth
   stretches, joined only where the pen turns back on itself; each stretch is a path and a nib, an
   ellipse with two half axes and an angle, all cubic B-splines on the same knots. Here the paths
   follow the plan and the nib is round, as wide as the stroke.
6. **fit**: the paths and nibs moved until the nib swept along every stroke paints the letters:
   the outline on the edge of some stroke, and nothing outside the ink, with a weak pull towards
   smooth paths and steady nibs. Where a stretch still misses by more than a few font units, a knot
   is added there and the fit runs again.
7. **export**: the fitted strokes as a TypeScript module for the app, timed at a steady pace of the
   pen, and moments of the writing drawn from it.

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

## In the app

The package is also `@essayist/quill` in the pnpm workspace. The export stage writes
`ductus/<project>.ts`, imported as `@essayist/quill/ductus/<project>` and typed by `types.ts`: the
letters' outline, and for each stroke its timing and the splines of its stretches. The worker's
`Quill` component samples the splines once, then paints by stamping the nib along the strokes on a
canvas clipped to the letters.

## Code

- `cli.py` runs the stages listed in `stages.py`, then writes the viewer page (`viewer.py`).
- Each stage is a module with a `run(project)`: `outline.py`, `skeleton.py`, `graph.py`,
  `plan.py`, `pen.py`, `fit.py`, `export.py`.
- `trace.py` follows the skeleton from node to node; `strands.py` resolves the crossings.
- `plan_file.py` reads `plan.quill`; `plan.py` checks it and lays out the strokes.
- `pen.py` holds the pen: stretches, the nib, and the edges of what it paints; `fit.py` moves them
  to fit the letters.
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
