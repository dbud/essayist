import { Effect, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { artifactType } from "#/flow/artifact.ts";
import { step } from "#/flow/step.ts";
import type { ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";

export const content = artifactType("content", Schema.String);

/** Binds a graph to a run over one file version. */
export const ReviewPin = Schema.Struct({
  runId: Schema.String,
  fileId: Schema.String,
  versionId: Schema.String,
});
export type ReviewPin = typeof ReviewPin.Type;

export const sourceStep = step<ReviewStepTypes>()({
  payload: ReviewPin,
  execute: ({ fileId, versionId }, { artifact }) =>
    Effect.gen(function* () {
      const files = yield* Files;
      const snapshot = yield* files.read(fileId, versionId);
      const numbered = snapshot.content
        .split("\n")
        .map((line, i) => `${String(i + 1).padStart(6)}: ${line}`)
        .join("\n");
      return [artifact("content", numbered)];
    }),
});
