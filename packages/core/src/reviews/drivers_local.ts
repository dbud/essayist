import { Context, Duration, Effect, Fiber, FiberMap, Layer, Option, Schedule } from "effect";

import { RunDrivers, wakeStaleRuns } from "./drivers.ts";
import { driveReviewRun, type DriveServices } from "./pipeline/drive.ts";
import { noopObserver } from "./pipeline/observer/noop.ts";
import { ReviewPacing } from "./pipeline/pacing.ts";
import type { ReviewRuns } from "./service.ts";
import type { RunRef } from "./types.ts";

export interface Interface {
  /** Waits for the drive of a run to end. Returns at once without a drive in this process. */
  join(runId: string): Effect.Effect<void>;
}

export class LocalDrivers extends Context.Service<LocalDrivers, Interface>()(
  "@essayist/core/reviews/LocalDrivers",
) {}

/**
 * Drives runs in this process, and stops them when the layer is released. A stopped run stays
 * running in the database, for `wakeStaleRuns` to resume.
 */
export const layerLocalDrivers: Layer.Layer<RunDrivers | LocalDrivers, never, DriveServices> =
  Layer.effectContext(
    Effect.gen(function* () {
      const services = yield* Effect.context<DriveServices>();
      const { retryMs } = yield* ReviewPacing;
      const drives = yield* FiberMap.make<string, boolean, never>();

      const driveUntilSettled = (ref: RunRef) =>
        driveReviewRun(ref, noopObserver).pipe(
          Effect.repeat({ until: (settled) => settled, schedule: Schedule.spaced(retryMs) }),
          Effect.provide(services),
        );

      const wake = (ref: RunRef) =>
        FiberMap.run(drives, ref.runId, driveUntilSettled(ref), {
          onlyIfMissing: true,
          startImmediately: false,
        }).pipe(Effect.asVoid);

      const join = Effect.fn("LocalDrivers.join")(function* (runId: string) {
        const drive = yield* FiberMap.get(drives, runId);
        if (Option.isSome(drive)) yield* Fiber.await(drive.value);
      });

      return Context.make(RunDrivers, { wake }).pipe(Context.add(LocalDrivers, { join }));
    }),
  );

/** Wakes stale runs every 15 seconds, for a process without a cron. */
export const layerWakeStaleRuns: Layer.Layer<never, never, RunDrivers | ReviewPacing | ReviewRuns> =
  wakeStaleRuns.pipe(
    Effect.withErrorReporting,
    Effect.catchCause((cause) => Effect.logError("waking stale review runs failed", { cause })),
    Effect.repeat(Schedule.spaced(Duration.seconds(15))),
    Effect.forkScoped,
    Layer.effectDiscard,
  );
