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

Typegen writes an env-only `worker-configuration.d.ts` (committed); rerun it after changing
`wrangler.jsonc` or the `.dev.vars` key set. `.dev.vars` must define `SENTRY_DSN`: the worker
refuses to serve without it, and CI's deploy job fails the same way before deploying.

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
