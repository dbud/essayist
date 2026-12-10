import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { LocalDrivers, Marks, ReviewRuns, RunDrivers, type WorkspaceId } from "@essayist/core";
import { Effect, type FileSystem } from "effect";
import { afterEach, beforeEach, expect, test } from "vitest";

import { inExperiment } from "./experiments.ts";
import { reviewEssay } from "./runs.ts";
import { type HarnessServices, layerHarness } from "./services.ts";

const PASS = `
name: Summary
models: [stub]
result: summarize
steps:
  summarize:
    prompt: "Summarize. {{essay}}"
    output: summary
`;

const MARKS_PASS = `
name: Marks
models: [stub]
result: mark
labels:
  grammar: Grammar
steps:
  mark:
    prompt: ["Mark it.", "{{labels}}", "{{essay}}"]
    output: marks
    labels: [grammar]
`;

let root: string;

const write = (path: string, text: string) => writeFileSync(join(root, path), text);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "harness-"));
  mkdirSync(join(root, "passes"));
  mkdirSync(join(root, "essays"));
  write("passes/first.yaml", PASS);
  write("passes/second.yaml", PASS);
  write("passes/marks.yaml", MARKS_PASS);
  write("essays/drafts.md", "Every draft begins as an excuse.");
});

afterEach(() => rmSync(root, { recursive: true }));

const run = <A, E>(
  experiment: string,
  program: Effect.Effect<A, E, FileSystem.FileSystem | HarnessServices | WorkspaceId>,
) =>
  inExperiment(experiment, program).pipe(
    Effect.provide(layerHarness(root)),
    Effect.provide(NodeFileSystem.layer),
    Effect.runPromise,
  );

/** Starts reviews without driving them, so they stay running. */
const undriven = Effect.provideService(RunDrivers, { wake: () => Effect.void });

const complete = (runId: string) => ReviewRuns.use((runs) => runs.completeRun(runId));

const listRuns = ReviewRuns.use((runs) => runs.listRuns());

test("different passes run on an essay at the same time", async () => {
  await run(
    "compare",
    Effect.gen(function* () {
      yield* reviewEssay(root, { pass: "first", essay: "drafts" });
      yield* reviewEssay(root, { pass: "second", essay: "drafts" });
      const again = yield* Effect.flip(reviewEssay(root, { pass: "first", essay: "drafts" }));
      expect(again._tag).toBe("ReviewRunActiveError");
    }).pipe(undriven),
  );
});

test("an essay gets a new version only when its text changes", async () => {
  const start = () =>
    run(
      "versions",
      reviewEssay(root, { pass: "first", essay: "drafts" }).pipe(
        Effect.tap(({ id }) => complete(id)),
        undriven,
      ),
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
  const start = undriven(reviewEssay(root, { pass: "first", essay: "drafts" }));
  const started = await run("one", start);
  await run("two", start);

  const runs = await run("one", listRuns);
  expect(runs.map(({ id }) => id)).toEqual([started.id]);
});

test("an invalid pass or a missing file starts no run", async () => {
  write("passes/broken.yaml", "name: Broken");
  await run(
    "errors",
    Effect.gen(function* () {
      const invalid = yield* Effect.flip(reviewEssay(root, { pass: "broken", essay: "drafts" }));
      const missing = yield* Effect.flip(reviewEssay(root, { pass: "first", essay: "absent" }));
      expect(invalid._tag).toBe("PassInvalidError");
      expect(missing._tag).toBe("PlatformError");
      expect(yield* listRuns).toEqual([]);
    }),
  );
});

test("a review runs to the end", async () => {
  const { settled, marks } = await run(
    "review",
    Effect.gen(function* () {
      const { id } = yield* reviewEssay(root, { pass: "marks", essay: "drafts" });
      yield* LocalDrivers.use((drivers) => drivers.join(id));
      return {
        settled: yield* ReviewRuns.use((runs) => runs.getRun(id)),
        marks: yield* Marks.use((store) => store.ofRun(id)),
      };
    }),
  );
  expect(settled.status).toBe("completed");
  expect(marks.length).toBeGreaterThan(0);
});
