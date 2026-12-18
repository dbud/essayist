# Development Guide

Essayist is a monorepo. `packages/core` (Effect services), `packages/worker` (Hono on Workers, Vite
and TypeScript 7), `packages/dbctl`, `packages/harness` and `packages/cli` (shared by the command
line tools) form a pnpm workspace; shared dev tooling (oxlint, oxfmt, TypeScript, vitest) lives at
the workspace root. `crates/wasm` holds the Rust diff core, built with wasm-pack by the pre-commit
hook.

## Uniform pnpm loop (core and worker)

Commands run from the repo root:

```
pnpm check          # oxfmt --check, oxlint, then tsc in each package
pnpm fmt            # oxfmt across the repo
pnpm lint           # oxlint across the repo
pnpm test           # vitest across the workspace (core, harness and worker)
pnpm build          # vite build of the worker package
```

Per-package form: `pnpm -C packages/core <script>` and `pnpm -C packages/worker <script>`. Scripts
on core and harness: check, fmt, lint, test. Scripts on cli and dbctl: check, fmt, lint. Scripts
on worker: build, check, deploy, dev, favicon, favicon:check, preview, typegen, fmt, lint, test,
test:do. `pnpm dbctl` and `pnpm harness` run the command line tools; `--help` lists their commands.

`pnpm test` leaves out the Durable Object tests of the worker, which run inside workerd with `pnpm
-C packages/worker test:do`. CI runs both.

pnpm-workspace.yaml lists `packages/*`, carries the catalog (shared version ranges for effect,
typescript, oxlint, oxfmt, vitest, vite) and the pnpm build-script allowances the worker package
needs. There is a single root pnpm-lock.yaml.

oxlint and oxfmt are the single linter and formatter; the configs are the root `.oxlintrc.json`
and `.oxfmtrc.json`, discovered by walking up from each package. `pnpm fmt` runs `oxfmt .`, which
also sorts imports and package.json fields, then reflows comments in our source files (`pnpm
fmt:comments`, parfit at width 100) when the `parfit` binary is installed; machines without it skip
that step. oxfmt leaves comment content alone, and `pnpm check` never runs parfit, so a missing tool
cannot fail CI. Sweep commits from a reflow pass belong in `.git-blame-ignore-revs`. Comment blocks
that must keep their column alignment, such as KV key layout tables, carry a `parfit-ignore` comment
line directly above them; parfit then passes the whole block through verbatim. Package `fmt` scripts
chain the same pass, so a per-package `pnpm fmt` reflows comments too. `pnpm check` starts with
`oxfmt --check .` (formatting must be clean) and `oxlint --deny-warnings .` (any finding fails).
Inline suppressions read `// oxlint-disable-next-line <rule> -- <reason>`.

Benchmarks are `*.bench.ts` files next to the sources (see
`packages/core/src/text/tokenized.bench.ts`); run with `pnpm -C packages/core exec vitest bench`.
The regular `pnpm test` ignores them.

Mechanical reformat commits are listed in the root `.git-blame-ignore-revs`. The prepare script
configures git to read that file after every pnpm install; to set it up by hand, run `git config
blame.ignoreRevsFile .git-blame-ignore-revs`.

Type checking is `tsc --noEmit` (TypeScript 7) in each package; the workspace root's binaries are on
PATH for member scripts. Each package extends the options in `tsconfig.base.json`. The tsconfig of
core adds the `dom` lib for portable web APIs and excludes the two dormant wasm diff files.

## Code layout (core)

- A type lives with the code that owns it: the module that produces it or defines the behaviour
  it describes.
- Service areas (`auth/`, `config/`, `files/`, `marks/`, `model/`, `reviews/`, `user_state/`,
  `workspace/`) are Effect services: `service.ts` holds the service, its implementations sit beside
  it (`*_d1.ts` for storage), and `types.ts` holds the models the service stores or sends and its
  errors, when it has any.
- Library areas (`flow/`, `text/`) have no `types.ts`: a module per concept, holding its types and
  functions together.
- Shapes that are decoded or encoded anywhere (storage, API, YAML, model output) are Effect
  schemas. Everything else, and all behaviour, is plain TypeScript.
- Imports go one way, from basic concepts to the ones built on them.
- A type gets a name when it is a concept, when it appears more than once, or when its inline
  form (utility types, objects of more than a few fields) is harder to read than its meaning.
  Otherwise it stays inline. A named type is exported only when another module uses it.

### Errors

- Every error raised in Effect code is a `Schema.TaggedError`. A plain `Error` subclass is only
  for code outside Effect.
- Data a handler or the UI may need (ids, names, limits) goes in fields of its own.
- An error with only a message has a `message` field, with no getter.
- An error that wraps a failure keeps it as `cause: Schema.Defect()` and builds its message from
  its fields and the cause in a `message` getter.

## Conventions

### Design

- Domain logic lives in core, as services and plain functions with their own tests. The worker,
  the harness and the command line tools handle transport and presentation.
- Layers talk through explicit, typed contracts, even with a single implementation: an output type
  declares its commit (`Commit`) instead of relying on names built from strings. With a contract,
  each module can be read on its own.
- Mistakes between parts defined in code are compile errors, not runtime checks. A registry
  `satisfies` a mapped type of its entries, a generic constructor builds a step from its
  declaration, and a node builder takes the config type of its kind. Generic and mapped types,
  `const` type parameters and curried functions are fine for this. Runtime checks are for data only:
  pass YAML, stored rows and model replies.
- New interfaces are designed afresh, not copied from older code. When every caller treats a
  missing value as a failure, the read fails with a typed error instead of returning an `Option`
  or `undefined`.
- Ready-made Effect modules (`Option`, `Schema`, `RcMap`, `FiberMap` and the like) replace
  hand-written equivalents. The conventions of the repo are a floor: where they fall behind
  idiomatic Effect, refactor them.

### Effect

- Functions are `Effect.fn("name")(function* …)` with inferred return types. Service interfaces
  and other important contracts keep explicit ones.
- Inside an Effect, print with `Console`. Formatting helpers return strings, so plain code can print
  them too.

### Optional fields

`exactOptionalPropertyTypes` is off, so TypeScript reads `effort?: Effort` as absent or `undefined`.
The rest follows from that:

- Build objects with optional fields directly, as in `effort: step.effort ?? document.effort`,
  not with conditional spreads. A `null` from an outside API becomes `undefined` at the edge (`??
  undefined`).
- In schemas, an optional field is `Schema.optional`: absent or `undefined`. Encoding keeps a key
  with `undefined`, and JSON and YAML drop it.
- `Schema.optionalKey` (absent, never `undefined`) is for the places where an `undefined` does harm:
  - schemas that become JSON Schema, such as model outputs and the input of MCP tools, since
    `optional` shows there as `null`
  - values inside `Schema.Json`, such as the configs of graph nodes, which reject `undefined`
  - the shapes of outside formats, such as the output of Claude Code

  Where such a value is built from an optional input, a conditional spread is still needed, with a
  comment saying why.

- Tests compare objects with optional fields using `expect(…).toEqual`, which treats a key with
  `undefined` as absent. `assertEquals` doesn't.

### Reads

Methods and functions for reading stored data use a single vocabulary:

| Name                    | Meaning                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `get<Thing>(key)`       | a single stored record; a missing one is a typed error                                                                       |
| `find<Thing>(key)`      | a single stored record, as an `Option`                                                                                       |
| `list<Things>(filter?)` | several stored records, in a stated order                                                                                    |
| `read` / `write`        | content rather than records: file versions and drafts                                                                        |
| `load<View>(…)`         | an Effect reading several services to build a view, such as `loadRunReport`; the pure builder is the bare noun (`runReport`) |
| `select*`               | the private SQL queries of a `*_d1.ts` layer                                                                                 |

### Imports

Inside the `#/` root of a package (`src/` for core and worker, the package folder for dbctl), a
module in the folder of the importer or below it is imported with `./…`, and anything else with
`#/…`. Imports never climb with `../`. Files above the root, such as `mod.ts` of core, use `#/`.

### Comments

- A comment covers only facts beyond the code and its types: a contract (order, failure modes, the
  checks and their timing), a non-obvious behaviour, or the reason for something surprising. Most
  declarations need none, and a comment never restates a name or a type.
- A comment on a declaration, exported or not, is a doc comment (`/** */`), which editors show
  on hover. `//` is for notes inside a body.
- Plain technical English with standard terms, and parameters in backticks. Describe the behaviour
  of the code, never behaviour it lacks. No figurative verbs and no examples for illustration.
- A comment opens with a noun phrase ("Schema of the model output."), never with a "What …" or
  "How …" clause.
- No noun followed by a clause: "the marks of a commit node", not "the marks a commit node placed";
  "a completed commit node", not "a commit node that completed". No sentence ends on the verb of
  such a clause.
- "a" or "a single" for indefinite meaning, not "one"; "of X" rather than chains of possessives;
  never the em dash.
- Line width is left to the tools (see above): write for content only. A doc comment that may need
  more than one line starts with `/**` on a line of its own, since parfit breaks a long first line.
  For Markdown, run `scripts/fmt-comments.sh`, which keeps numbered lists apart; bare parfit merges
  them.

### Commits

- Conventional Commits: `<type>(<scope>): <subject>`, in the imperative, with no trailing period.
- The subject usually says it all. A body of a sentence or two is only for a reason missing from
  the subject and needed in the history.
- Small, focused commits, each passing `pnpm check`.
- A file moves with `git mv` in a commit of its own, with only import paths changed, so blame and
  `git log --follow` keep its history. Changes inside the file go in the next commit.

### Database schema

Until production holds real data, schema changes go into `packages/core/migrations/0001_init.sql`,
and stored rows need no backward compatibility. Local and remote D1 databases can be dropped at
any time: `pnpm dbctl reset`, then `pnpm dbctl seed`. Both take `--remote`, and a remote reset asks
for `--yes`.

### Debug overlays

Debug overlays in the worker (outlines, guides, markers) use a single colour outside the design,
such as cyan, blue or magenta, never red, the accent of the design.

## Testing (core)

core runs vitest (`pnpm test`; config in `packages/core/vitest.config.ts`). The suite uses
`@std/assert` (via the JSR npm alias). Tests of the D1 layers run on an in-memory SQLite database
with the migrations applied: `testLayerD1` in `src/d1/testing.ts` builds a layer over a fresh
database, and `src/d1/sqlite.ts` is the `node:sqlite` stand-in for D1 it runs on. The review tests
share fixtures in `src/reviews/testing.ts`.

The diff wasm convergence tests (`diff_wasm_test.ts`) are dormant until the WASM worker returns
(ESS-90).

## Workers App

`packages/worker` is a pnpm workspace package depending on `@essayist/core` via
`workspace:*` (a live source symlink). Its wrangler config sits next to its vite config
(`packages/worker/wrangler.jsonc`, main points to `./src/main.ts`); no celld compatibility
requirement: Cloudflare-only keys (assets, bindings) are fine to add as the migration needs them.

```
pnpm -C packages/worker dev       # vite dev (wrangler dev with HMR)
pnpm -C packages/worker preview   # preview the built bundle
pnpm -C packages/worker typegen   # regenerate Workers types from wrangler
pnpm -C packages/worker deploy    # live environment; CI deploys on main pushes
```

Typegen writes `worker-configuration.d.ts` (committed): the env and the runtime types of
the installed workerd. The Durable Object needs the runtime types (`cloudflare:workers`,
`DurableObjectState`), and a workerd update rewrites much of the file. Rerun typegen after changing
`wrangler.jsonc` or the `.dev.vars` key set. `.dev.vars` must define `SENTRY_DSN`: the worker
refuses to serve without it, and CI's deploy job fails the same way before deploying.

With `DEV_MODEL_URL=http://localhost:5173/__dev/model` in `.dev.vars`, reviews in `vite dev` ask
Claude through `claude -p`, within the limits of your Claude plan: the dev server answers the model
calls of the worker (`scripts/dev-model.ts`) and prints a line for each. `DEV_MODEL` sets the model
of every step, whatever the pass names (default `sonnet`). The port must match the dev server.
Without the URL, and in builds, reviews use the stub.

CI gates every branch push. Pushes to main deploy the live worker once the checks pass; other branch
pushes run checks only. Manual workflow dispatches deploy prod from any ref.

## Harness

`packages/harness` runs review passes on the engine of core outside the app, for working on passes.
It works on a folder with passes in `passes/*.yaml` and essays in `essays/*.md`:

```
pnpm harness run <experiment> <pass> <essay> --folder <folder>
```

This reviews the essay and prints the marks. Give the pass and the essay by file name, without the
extension. The stub model answers by default; `--model sonnet` asks Claude through `claude -p`,
within the limits of your Claude plan, and stores the answers in `answers/`. Runs are stored in
`state/harness.sqlite` of the folder, with a workspace per experiment. `--folder` defaults to the
current folder.

`pnpm harness mcp` serves reviews as MCP tools over stdin and stdout, for a coding agent. An MCP
client has to start `node packages/harness/run.ts mcp` directly, since pnpm prints to stdout.

Like dbctl, it starts through a Vite module runner (`packages/cli/src/run.ts`), since core imports
raw files.

## Favicon

`public/favicon.svg`, `public/favicon.ico` (16/32/48) and `public/apple-touch-icon.png` are
generated from the shared logo mark in `packages/worker/src/components/logo/logo-mark.ts`, which
also feeds the `EssayistLogo` component. `pnpm -C packages/worker run favicon` regenerates the
assets (commit the results); `favicon:check` verifies byte parity and runs in CI.

## WASM

`crates/wasm` compiles the Rust diff core to WASM with `wasm-pack`, emitting `crates/wasm/pkg/`
(imported as `@essayist/wasm`). The pkg is force-tracked in git; the pre-commit hook rebuilds and
re-stages it when Rust sources change. The editor currently ports to the pure-JS diff in core; the
wasm diff worker returns with ESS-90.

## Pre-commit Checklist

- `pnpm check`
- `pnpm test`

The `.husky/pre-commit` hook runs `cargo fmt --check` and `cargo clippy --all-targets -- -D
warnings` (plus a `wasm-pack` rebuild and re-staging of `crates/wasm/pkg/`) when Rust files are
staged, then lint-staged on the staged files: oxfmt, the comment reflow and oxlint, as configured
under `lint-staged` in the root `package.json`. lint-staged sets unstaged changes aside while it
runs, so a partly staged file commits exactly as staged, and files outside the commit are never
touched. Comment wrapping needs no care while editing; the hook reflows it. The `.husky/pre-push`
hook runs the full `pnpm check`, with the type checks, before every push.
