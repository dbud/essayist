import { Effect, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { FileVersionRef } from "#/files/types.ts";
import { artifactType } from "#/flow/artifact.ts";
import { step } from "#/flow/step.ts";

export const attachments = artifactType(
  "attachments",
  Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
);

/** The versions of files attached to the run, such as a rubric, with their paths, in the order
 * given. */
export const attachmentsStep = step()({
  config: Schema.Struct({ versions: Schema.optionalKey(Schema.Array(FileVersionRef)) }),
  run: Effect.fn("attachmentsStep")(function* ({ versions = [] }, { artifact }) {
    const files = yield* Files;
    const readAttachment = Effect.fn("readAttachment")(function* ({
      fileId,
      versionId,
    }: FileVersionRef) {
      const file = yield* files.getFile(fileId);
      const snapshot = yield* files.read(fileId, versionId);
      return { path: file.path, content: snapshot.content };
    });
    return [yield* artifact(attachments, yield* Effect.forEach(versions, readAttachment))];
  }),
});
