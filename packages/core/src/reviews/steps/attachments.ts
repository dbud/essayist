import { Effect, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { FileVersionRef } from "#/files/types.ts";

import { refInput } from "./input.ts";

export const Attachment = Schema.Struct({ path: Schema.String, content: Schema.String });

/** Versions of files given to the run. */
export const attachmentsInput = refInput({
  kind: "attachments",
  ref: FileVersionRef,
  item: Attachment,
  read: Effect.fn("readAttachment")(function* ({ fileId, versionId }) {
    const files = yield* Files;
    const file = yield* files.getFile(fileId);
    const { content } = yield* files.read(fileId, versionId);
    return { path: file.path, content };
  }),
});
