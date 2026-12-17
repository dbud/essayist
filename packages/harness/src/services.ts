import type { CommandError } from "@essayist/cli";
import {
  type CoreServices,
  createStubModelClient,
  DEFAULT_REVIEW_PACING,
  layerCoreD1,
  layerLocalDrivers,
  type LocalDrivers,
  ModelClient,
  type ModelProvider,
  ReviewPacing,
  type RunDrivers,
} from "@essayist/core";
import { layerSqliteAt } from "@essayist/core/sqlite";
import { Effect, type FileSystem, Layer, type PlatformError } from "effect";

import { layerStoredAnswers } from "./answers.ts";
import { Folder, layerFolder } from "./folder.ts";

export type HarnessServices =
  | CoreServices
  | Folder
  | LocalDrivers
  | ModelClient
  | ReviewPacing
  | RunDrivers;

/** Asks the stub for the model `stub`, and the `ModelProvider` for any other. */
const layerModelClient = Layer.effect(
  ModelClient,
  Effect.gen(function* () {
    const client = yield* ModelClient;
    const stub = createStubModelClient();
    return ModelClient.of({
      callModelStructured: (request, schema, options) =>
        (request.models[0] === "stub" ? stub : client).callModelStructured(
          request,
          schema,
          options,
        ),
    });
  }),
).pipe(Layer.provide(ModelClient.layer), Layer.provide(layerStoredAnswers));

const layerDatabase = Layer.unwrap(Effect.map(Folder, ({ database }) => layerSqliteAt(database)));

/** Services for running reviews in the folder `root`, with a database and stored answers. */
export function layerHarness(
  root: string,
): Layer.Layer<
  HarnessServices,
  CommandError | PlatformError.PlatformError,
  FileSystem.FileSystem | ModelProvider
> {
  const services = Layer.mergeAll(
    Layer.provide(layerCoreD1, layerDatabase),
    layerModelClient,
    Layer.succeed(ReviewPacing, DEFAULT_REVIEW_PACING),
  );
  return layerLocalDrivers.pipe(
    Layer.provideMerge(services),
    Layer.provideMerge(layerFolder(root)),
  );
}
