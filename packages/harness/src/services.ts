import type { CommandError } from "@essayist/cli";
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
} from "@essayist/core";
import { layerSqliteAt } from "@essayist/core/sqlite";
import { Effect, type FileSystem, Layer, type PlatformError } from "effect";

import { Folder, layerFolder } from "./folder.ts";

export type HarnessServices =
  | CoreServices
  | Folder
  | LocalDrivers
  | ModelClient
  | ReviewPacing
  | RunDrivers;

const layerDatabase = Layer.unwrap(Effect.map(Folder, ({ database }) => layerSqliteAt(database)));

/** Services for running reviews in the folder `root`, on a database of its own. */
export function layerHarness(
  root: string,
): Layer.Layer<HarnessServices, CommandError | PlatformError.PlatformError, FileSystem.FileSystem> {
  const services = Layer.mergeAll(
    Layer.provide(layerCoreD1, layerDatabase),
    Layer.succeed(ModelClient, createStubModelClient()),
    Layer.succeed(ReviewPacing, DEFAULT_REVIEW_PACING),
  );
  return layerLocalDrivers.pipe(
    Layer.provideMerge(services),
    Layer.provideMerge(layerFolder(root)),
  );
}
