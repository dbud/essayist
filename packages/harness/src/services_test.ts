import { expect, layer } from "@effect/vitest";
import { DEFAULT_REVIEW_PACING, LocalDrivers, ReviewRuns, RunDrivers } from "@essayist/core";
import { Effect } from "effect";
import { TestClock } from "effect/testing";

import { inExperiment } from "./experiments.ts";
import { startEssayReview } from "./runs.ts";
import { layerResume } from "./services.ts";
import { Folder, layerTest } from "./testing.ts";

const { staleMs } = DEFAULT_REVIEW_PACING;

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("layerResume finishes a run left by another process, once its lease expires", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const { id } = yield* startEssayReview(yield* Folder, {
        experiment: "resume",
        pass: "marks",
        essay: "drafts",
      }).pipe(Effect.provideService(RunDrivers, { wake: () => Effect.void }));
      yield* runs.claimRun(id, { owner: "another process", staleMs });

      yield* Effect.gen(function* () {
        yield* TestClock.adjust(staleMs - 1);
        expect((yield* runs.getRun(id)).status).toBe("running");
        yield* TestClock.adjust("30 seconds");
        yield* LocalDrivers.use((drivers) => drivers.join(id));
        expect((yield* runs.getRun(id)).status).toBe("completed");
      }).pipe(Effect.provide(layerResume));
    }).pipe(inExperiment("resume")),
  );
});
