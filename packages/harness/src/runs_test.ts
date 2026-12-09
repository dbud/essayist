import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type CoreServices, ReviewRuns, WorkspaceId } from "@essayist/core";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, test } from "vitest";

import { experimentWorkspace } from "./experiments.ts";
import { startRun } from "./runs.ts";
import { layerHarness } from "./services.ts";

const PASS = `
name: Summary
models: [stub]
result: summarize
steps:
  summarize:
    prompt: "Summarize. {{essay}}"
    output: summary
`;

let root: string;

const write = (path: string, text: string) => writeFileSync(join(root, path), text);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "harness-"));
  mkdirSync(join(root, "passes"));
  mkdirSync(join(root, "essays"));
  write("passes/first.yaml", PASS);
  write("passes/second.yaml", PASS);
  write("essays/drafts.md", "Every draft begins as an excuse.");
});

afterEach(() => rmSync(root, { recursive: true }));

const inExperiment = <A, E>(
  name: string,
  program: Effect.Effect<A, E, CoreServices | WorkspaceId>,
) =>
  Effect.gen(function* () {
    const wsId = yield* experimentWorkspace(name);
    return yield* Effect.provideService(program, WorkspaceId, { wsId });
  }).pipe(Effect.provide(layerHarness(root)), Effect.runPromise);

const complete = (runId: string) => ReviewRuns.use((runs) => runs.completeRun(runId));

const listRuns = ReviewRuns.use((runs) => runs.listRuns());

test("different passes run on an essay at the same time", async () => {
  await inExperiment(
    "compare",
    Effect.gen(function* () {
      yield* startRun(root, { pass: "first", essay: "drafts" });
      yield* startRun(root, { pass: "second", essay: "drafts" });
      const again = yield* Effect.flip(startRun(root, { pass: "first", essay: "drafts" }));
      expect(again._tag).toBe("ReviewRunActiveError");
    }),
  );
});

test("an essay gets a new version only when its text changes", async () => {
  const start = () =>
    inExperiment(
      "versions",
      Effect.tap(startRun(root, { pass: "first", essay: "drafts" }), (run) => complete(run.id)),
    );
  const first = await start();
  const unchanged = await start();
  write("essays/drafts.md", "Every draft begins as a promise.");
  const edited = await start();

  expect(unchanged.versionId).toBe(first.versionId);
  expect(edited.versionId).not.toBe(first.versionId);
  expect(edited.fileId).toBe(first.fileId);
});

test("experiments keep their runs apart", async () => {
  const start = startRun(root, { pass: "first", essay: "drafts" });
  const run = await inExperiment("one", start);
  await inExperiment("two", start);

  const runs = await inExperiment("one", listRuns);
  expect(runs.map(({ id }) => id)).toEqual([run.id]);
});

test("an invalid pass or a missing file starts no run", async () => {
  write("passes/broken.yaml", "name: Broken");
  await inExperiment(
    "errors",
    Effect.gen(function* () {
      const invalid = yield* Effect.flip(startRun(root, { pass: "broken", essay: "drafts" }));
      const missing = yield* Effect.flip(startRun(root, { pass: "first", essay: "absent" }));
      expect(invalid._tag).toBe("PassInvalidError");
      expect(missing._tag).toBe("SourceFileError");
      expect(yield* listRuns).toEqual([]);
    }),
  );
});
