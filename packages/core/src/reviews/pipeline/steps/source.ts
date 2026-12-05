import { Effect, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { step } from "#/flow/registry.ts";
import type { ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";

export const SourcePin = Schema.Struct({ fileId: Schema.String, versionId: Schema.String });
export type SourcePin = typeof SourcePin.Type;

export const sourceStep = step<ReviewStepTypes>()({
  payload: SourcePin,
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
