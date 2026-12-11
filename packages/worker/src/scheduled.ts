import { wakeStaleRuns } from "@essayist/core";
import { Effect } from "effect";

import { env } from "./env.ts";
import { runtime, type WorkerServices } from "./runtime.ts";

type ScheduledJob = Effect.Effect<void, never, WorkerServices>;

/** Run on every cron tick, in order. A failed job is reported, and runs again on the next tick. */
const jobs: ReadonlyArray<ScheduledJob> = [wakeStaleRuns];

export function scheduled(
  _controller: ScheduledController,
  workerEnv: Cloudflare.Env,
): Promise<void> {
  return runtime(env(workerEnv)).runPromise(
    Effect.forEach(
      jobs,
      (job) =>
        job.pipe(
          Effect.withErrorReporting,
          Effect.catchCause((cause) => Effect.logError("a scheduled job failed", cause)),
        ),
      { discard: true },
    ),
  );
}
