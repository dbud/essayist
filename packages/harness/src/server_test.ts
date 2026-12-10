import { expect, layer } from "@effect/vitest";
import { DEFAULT_REVIEW_PACING, LocalDrivers, ReviewRuns, RunDrivers } from "@essayist/core";
import { Effect, Stdio, Stream } from "effect";
import { TestClock } from "effect/testing";

import { inExperiment } from "./experiments.ts";
import { startEssayReview } from "./runs.ts";
import { serve } from "./server.ts";
import { Folder, layerTest } from "./testing.ts";

const { staleMs } = DEFAULT_REVIEW_PACING;

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("serve returns when the client closes stdin", () =>
    Effect.gen(function* () {
      yield* serve(yield* Folder);
    }).pipe(Effect.provide(Stdio.layerTest({ stdin: Stream.empty }))),
  );

  it.effect("serve resumes a run left by another process", () =>
    Effect.gen(function* () {
      const root = yield* Folder;
      const runs = yield* ReviewRuns;
      const target = { experiment: "resume", pass: "marks", essay: "drafts" };
      const { id } = yield* startEssayReview(root, target).pipe(
        Effect.provideService(RunDrivers, { wake: () => Effect.void }),
      );
      yield* runs.claimRun(id, { owner: "another process", staleMs });

      yield* Effect.forkChild(serve(root));
      yield* TestClock.adjust(2 * staleMs);
      yield* LocalDrivers.use((drivers) => drivers.join(id));
      expect((yield* runs.getRun(id)).status).toBe("completed");
    }).pipe(inExperiment("resume"), Effect.provide(Stdio.layerTest({ stdin: Stream.never }))),
  );
});
