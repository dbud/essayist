import { join } from "node:path";

import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { expect, layer } from "@effect/vitest";
import { LocalDrivers, Marks, ReviewRuns, RunDrivers } from "@essayist/core";
import { Context, Effect, FileSystem, Layer } from "effect";

import { inExperiment } from "./experiments.ts";
import { reviewEssay } from "./runs.ts";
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

const FILES = {
  "passes/first.yaml": PASS,
  "passes/second.yaml": PASS,
  "passes/marks.yaml": MARKS_PASS,
  "essays/drafts.md": "Every draft begins as an excuse.",
};

/** Path of a temporary folder with `FILES`, removed after the test. */
class Folder extends Context.Service<Folder, string>()("@essayist/harness/test/Folder") {
  static readonly layer = Layer.effect(
    Folder,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "harness-" });
      yield* fs.makeDirectory(join(root, "passes"));
      yield* fs.makeDirectory(join(root, "essays"));
      for (const [path, text] of Object.entries(FILES)) {
        yield* fs.writeFileString(join(root, path), text);
      }
      return root;
    }),
  );
}

const layerTest = Layer.unwrap(Effect.map(Folder, layerHarness)).pipe(
  Layer.provideMerge(Folder.layer),
  Layer.provideMerge(NodeFileSystem.layer),
);

const write = (path: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString(join(yield* Folder, path), text);
  });

const review = (pass: string, essay = "drafts") =>
  Effect.flatMap(Folder, (root) => reviewEssay(root, { pass, essay }));

/** Starts reviews without driving them, so they stay running. */
const undriven = Effect.provideService(RunDrivers, { wake: () => Effect.void });

const listRuns = ReviewRuns.use((runs) => runs.listRuns());

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("different passes run on an essay at the same time", () =>
    Effect.gen(function* () {
      yield* review("first");
      yield* review("second");
      const again = yield* Effect.flip(review("first"));
      expect(again._tag).toBe("ReviewRunActiveError");
    }).pipe(undriven, inExperiment("compare")),
  );

  it.effect("an essay gets a new version only when its text changes", () =>
    Effect.gen(function* () {
      const completed = Effect.tap(review("first"), ({ id }) =>
        ReviewRuns.use((runs) => runs.completeRun(id)),
      );
      const first = yield* completed;
      const unchanged = yield* completed;
      yield* write("essays/drafts.md", "Every draft begins as a promise.");
      const edited = yield* completed;

      expect(unchanged.versionId).toBe(first.versionId);
      expect(edited.versionId).not.toBe(first.versionId);
      expect(edited.fileId).toBe(first.fileId);
    }).pipe(undriven, inExperiment("versions")),
  );

  it.effect("experiments keep their runs apart", () =>
    Effect.gen(function* () {
      const started = yield* review("first").pipe(inExperiment("one"));
      yield* review("first").pipe(inExperiment("two"));

      const runs = yield* listRuns.pipe(inExperiment("one"));
      expect(runs.map(({ id }) => id)).toEqual([started.id]);
    }).pipe(undriven),
  );

  it.effect("an invalid pass or a missing file starts no run", () =>
    Effect.gen(function* () {
      yield* write("passes/broken.yaml", "name: Broken");
      const invalid = yield* Effect.flip(review("broken"));
      const missing = yield* Effect.flip(review("first", "absent"));
      expect(invalid._tag).toBe("PassInvalidError");
      expect(missing._tag).toBe("PlatformError");
      expect(yield* listRuns).toEqual([]);
    }).pipe(inExperiment("errors")),
  );

  it.effect("a review runs to the end", () =>
    Effect.gen(function* () {
      const { id } = yield* review("marks");
      yield* LocalDrivers.use((drivers) => drivers.join(id));
      const settled = yield* ReviewRuns.use((runs) => runs.getRun(id));
      const marks = yield* Marks.use((store) => store.ofRun(id));
      expect(settled.status).toBe("completed");
      expect(marks.length).toBeGreaterThan(0);
    }).pipe(inExperiment("review")),
  );
});
