import { Effect, Schema } from "effect";

import { Brief } from "#/files/brief.ts";
import { Files } from "#/files/service.ts";
import { artifactType } from "#/flow/artifact.ts";
import { step } from "#/flow/step.ts";
import { ReviewPin } from "#/reviews/drive/pin.ts";

export const brief = artifactType("brief", Brief);

/** The brief of the pinned version. */
export const briefStep = step()({
  config: Schema.Struct({}),
  run: Effect.fn("briefStep")(function* (_, { artifact }) {
    const { fileId, versionId } = yield* ReviewPin;
    const files = yield* Files;
    const snapshot = yield* files.read(fileId, versionId);
    return [yield* artifact(brief, snapshot.brief)];
  }),
});
