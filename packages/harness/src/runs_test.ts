import { join } from "node:path";

import { expect, layer } from "@effect/vitest";
import { ReviewRuns, RunDrivers } from "@essayist/core";
import { Effect, FileSystem } from "effect";

import { inExperiment, listExperiments } from "./experiments.ts";
import { reviewEssay, startEssayReview } from "./runs.ts";
import { Folder, layerTest } from "./testing.ts";

const write = (path: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString(join(yield* Folder, path), text);
  });

const start = (experiment: string, pass: string, essay = "drafts") =>
  Effect.flatMap(Folder, (root) => startEssayReview(root, { experiment, pass, essay }));

/** Starts reviews without driving them, so they stay running. */
const undriven = Effect.provideService(RunDrivers, { wake: () => Effect.void });

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("different passes run on an essay at the same time", () =>
    Effect.gen(function* () {
      yield* start("compare", "first");
      yield* start("compare", "second");
      const again = yield* Effect.flip(start("compare", "first"));
      expect(again._tag).toBe("ReviewRunActiveError");
    }).pipe(undriven),
  );

  it.effect("an essay gets a new version only when its text changes", () =>
    Effect.gen(function* () {
      const completed = Effect.tap(start("versions", "first"), ({ id }) =>
        ReviewRuns.use((runs) => runs.completeRun(id)).pipe(inExperiment("versions")),
      );
      const first = yield* completed;
      const unchanged = yield* completed;
      yield* write("essays/drafts.md", "Every draft begins as a promise.");
      const edited = yield* completed;

      expect(unchanged.versionId).toBe(first.versionId);
      expect(edited.versionId).not.toBe(first.versionId);
      expect(edited.fileId).toBe(first.fileId);
    }).pipe(undriven),
  );

  it.effect("experiments keep their runs apart", () =>
    Effect.gen(function* () {
      const started = yield* start("one", "first");
      yield* start("two", "first");

      const runs = yield* ReviewRuns.use((store) => store.listRuns()).pipe(inExperiment("one"));
      expect(runs.map(({ id }) => id)).toEqual([started.id]);
    }).pipe(undriven),
  );

  it.effect("an invalid pass or a missing file creates no experiment", () =>
    Effect.gen(function* () {
      yield* write("passes/broken.yaml", "name: Broken");
      const invalid = yield* Effect.flip(start("errors", "broken"));
      const missing = yield* Effect.flip(start("errors", "first", "absent"));
      expect(invalid._tag).toBe("PassInvalidError");
      expect(missing._tag).toBe("PlatformError");
      expect(yield* listExperiments).toEqual([]);
    }),
  );

  it.effect("a review runs to the end", () =>
    Effect.gen(function* () {
      const { run, marks } = yield* reviewEssay(yield* Folder, {
        experiment: "review",
        pass: "marks",
        essay: "drafts",
      });
      expect(run.status).toBe("completed");
      expect(marks.length).toBeGreaterThan(0);
    }),
  );
});
