/** Services for running reviews on the database of a folder. */

import { mkdirSync } from "node:fs";
import { join } from "node:path";

import {
  type CoreServices,
  createStubModelClient,
  layerCoreD1,
  layerLocalDrivers,
  type LocalDrivers,
  ModelClient,
  ReviewPacing,
  type RunDrivers,
  seedDefaultConfig,
} from "@essayist/core";
import { layerSqliteAt } from "@essayist/core/sqlite";
import { Effect, Layer } from "effect";

export type HarnessServices = CoreServices | LocalDrivers | ModelClient | ReviewPacing | RunDrivers;

/** Creates the database when it is missing, with the default config of the app. */
function layerCore(root: string): Layer.Layer<CoreServices> {
  const client = Layer.unwrap(
    Effect.sync(() => {
      const state = join(root, "state");
      mkdirSync(state, { recursive: true });
      return layerSqliteAt(join(state, "harness.sqlite"));
    }),
  );
  return Layer.effectDiscard(seedDefaultConfig).pipe(
    Layer.provideMerge(layerCoreD1),
    Layer.provide(client),
  );
}

export function layerHarness(root: string): Layer.Layer<HarnessServices> {
  const services = Layer.mergeAll(
    layerCore(root),
    Layer.succeed(ModelClient, createStubModelClient()),
    // the defaults of the worker
    Layer.succeed(ReviewPacing, { heartbeatMs: 30_000, staleMs: 75_000, retryMs: 90_000 }),
  );
  return Layer.provideMerge(layerLocalDrivers, services);
}
