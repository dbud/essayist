import { Effect, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { artifactType } from "#/flow/artifact.ts";
import { step } from "#/flow/step.ts";
import { ReviewPin } from "#/reviews/pipeline/pin.ts";
import { numberLines } from "#/text/lines.ts";

export const content = artifactType("content", Schema.String);

/** The essay of the pinned version, with numbered lines. */
export const sourceStep = step()({
  config: Schema.Struct({}),
  run: (_, { artifact }) =>
    Effect.gen(function* () {
      const { fileId, versionId } = yield* ReviewPin;
      const files = yield* Files;
      const snapshot = yield* files.read(fileId, versionId);
      return [yield* artifact(content, numberLines(snapshot.content))];
    }),
});
