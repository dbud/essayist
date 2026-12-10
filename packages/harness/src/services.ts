/** Services for running reviews on the database of a folder. */

import { join } from "node:path";

import {
  type CoreServices,
  createStubModelClient,
  DEFAULT_REVIEW_PACING,
  layerCoreD1,
  layerLocalDrivers,
  type LocalDrivers,
  ModelClient,
  ReviewPacing,
  type RunDrivers,
  wakeStaleRuns,
} from "@essayist/core";
import { layerSqliteAt } from "@essayist/core/sqlite";
import { Duration, Effect, FileSystem, Layer, type PlatformError, Schedule } from "effect";

export type HarnessServices = CoreServices | LocalDrivers | ModelClient | ReviewPacing | RunDrivers;

/** Creates the database when it is missing. */
function layerCore(
  root: string,
): Layer.Layer<CoreServices, PlatformError.PlatformError, FileSystem.FileSystem> {
  return Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const state = join(root, "state");
      yield* fs.makeDirectory(state, { recursive: true });
      return Layer.provide(layerCoreD1, layerSqliteAt(join(state, "harness.sqlite")));
    }),
  );
}

export function layerHarness(
  root: string,
): Layer.Layer<HarnessServices, PlatformError.PlatformError, FileSystem.FileSystem> {
  const services = Layer.mergeAll(
    layerCore(root),
    Layer.succeed(ModelClient, createStubModelClient()),
    Layer.succeed(ReviewPacing, DEFAULT_REVIEW_PACING),
  );
  return Layer.provideMerge(layerLocalDrivers, services);
}

/** Resumes interrupted runs, soon after the lease of their last driver expires. */
export const layerResume: Layer.Layer<never, never, HarnessServices> = wakeStaleRuns.pipe(
  Effect.catchCause((cause) => Effect.logError("waking stale review runs failed", { cause })),
  Effect.repeat(Schedule.spaced(Duration.seconds(15))),
  Effect.forkScoped,
  Layer.effectDiscard,
);
