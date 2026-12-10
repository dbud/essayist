import { join } from "node:path";

import { expect, layer } from "@effect/vitest";
import { ReviewRuns, RunDrivers } from "@essayist/core";
import { Effect, FileSystem } from "effect";

import { inExperiment } from "./experiments.ts";
import { reviewEssay, startEssayReview } from "./runs.ts";
import { Folder, layerTest } from "./testing.ts";

const write = (path: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString(join(yield* Folder, path), text);
  });

const review = (pass: string, essay = "drafts") =>
  Effect.flatMap(Folder, (root) => startEssayReview(root, { pass, essay }));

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
      const { run, marks } = yield* reviewEssay(yield* Folder, { pass: "marks", essay: "drafts" });
      expect(run.status).toBe("completed");
      expect(marks.length).toBeGreaterThan(0);
    }).pipe(inExperiment("review")),
  );
});
