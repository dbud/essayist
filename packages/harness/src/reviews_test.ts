import { join } from "node:path";

import { expect, layer } from "@effect/vitest";
import { ModelProvider, type ModelRequest, ReviewRuns, RunDrivers } from "@essayist/core";
import { Effect, FileSystem, Option } from "effect";
import { TestClock } from "effect/testing";

import { inExperiment, listExperiments } from "./experiments.ts";
import { latestReview, reviewEssay, startReview } from "./reviews.ts";
import { layerHarness } from "./services.ts";
import { layerTest, layerTestRoot, TestRoot } from "./testing.ts";

const write = (path: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString(join(yield* TestRoot, path), text);
  });

const start = (experiment: string, pass: string, essay = "drafts") =>
  startReview({ experiment, pass, essay, model: "stub" });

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
      const { run, report } = yield* reviewEssay({
        experiment: "review",
        pass: "marks",
        essay: "drafts",
        model: "stub",
      });
      expect(run.status).toBe("completed");
      expect(report.steps.map(({ id, state }) => [id, state])).toEqual([["mark", "completed"]]);
      expect(report.steps[0].commits[0].placed.length).toBeGreaterThan(0);
    }),
  );

  it.effect("latestReview finds the newest run of an essay with a pass", () =>
    Effect.gen(function* () {
      const target = { experiment: "latest", pass: "marks", essay: "drafts", model: "stub" };
      yield* reviewEssay(target);
      yield* TestClock.adjust("1 second");
      const second = yield* reviewEssay(target);
      yield* reviewEssay({ ...target, pass: "first" });

      expect(yield* latestReview(target)).toEqual(second);
    }),
  );

  it.effect("latestReview fails for a pass without a review", () =>
    Effect.gen(function* () {
      const target = { experiment: "latest", pass: "marks", essay: "drafts", model: "stub" };
      yield* reviewEssay(target);
      const error = yield* Effect.flip(latestReview({ ...target, pass: "first" }));
      expect(error.message).toBe('no review at first/stub/drafts.md in "latest"');
    }),
  );
});

layer(layerTestRoot, { buildPerTest: true })((it) => {
  it.effect("a review asks the chosen model, and a repeated one uses the stored answers", () =>
    Effect.gen(function* () {
      const requests: ModelRequest[] = [];
      const complete = (request: ModelRequest) =>
        Effect.sync(() => {
          requests.push(request);
          return { model: "claude-opus-5-5", text: '{"summary":"Solid draft."}' };
        });

      yield* Effect.gen(function* () {
        const target = { pass: "first", essay: "drafts", model: "opus" };
        const { run } = yield* reviewEssay({ ...target, experiment: "one" });
        expect(Option.getOrThrow(run.result).data).toEqual({ summary: "Solid draft." });
        const { report } = yield* reviewEssay({ ...target, experiment: "two" });
        expect(report.totals.modelCalls).toBe(1);
      }).pipe(
        Effect.provide(layerHarness(yield* TestRoot)),
        Effect.provideService(ModelProvider, { complete }),
      );

      expect(requests.map(({ models }) => models)).toEqual([["opus"]]);
      expect(requests[0].prompt).toContain("Every draft begins as an excuse.");
    }),
  );
});
