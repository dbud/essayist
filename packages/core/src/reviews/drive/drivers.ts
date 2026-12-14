import { Context, Effect } from "effect";

import { ReviewRuns } from "#/reviews/service.ts";
import type { RunRef } from "#/reviews/types.ts";

import { ReviewPacing } from "./pacing.ts";

export interface Interface {
  /** Starts driving the run in the background. Waking a run twice drives it once. */
  wake(ref: RunRef): Effect.Effect<void>;
}

export class RunDrivers extends Context.Service<RunDrivers, Interface>()(
  "@essayist/core/reviews/RunDrivers",
) {}

/** Wakes every running run without a live driver. Meant to run on a schedule. */
export const wakeStaleRuns: Effect.Effect<void, never, RunDrivers | ReviewPacing | ReviewRuns> =
  Effect.gen(function* () {
    const runs = yield* ReviewRuns;
    const drivers = yield* RunDrivers;
    const { staleMs } = yield* ReviewPacing;
    for (const ref of yield* runs.staleRuns(staleMs)) {
      yield* Effect.logWarning("waking a stale review run").pipe(
        Effect.andThen(drivers.wake(ref)),
        Effect.withErrorReporting,
        Effect.catchCause((cause) => Effect.logError("waking a stale review run failed", cause)),
        Effect.annotateLogs({ ...ref }),
      );
    }
  });
