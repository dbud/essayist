import { join } from "node:path";

import { Files, readPass, startRun } from "@essayist/core";
import { Effect, FileSystem } from "effect";

/**
 * Starts a review of `essays/<essay>.md` with `passes/<pass>.yaml`. The essay is stored per pass,
 * so different passes can review it at the same time.
 */
export const reviewEssay = Effect.fn("reviewEssay")(function* (
  root: string,
  { pass, essay }: { readonly pass: string; readonly essay: string },
) {
  const fs = yield* FileSystem.FileSystem;
  const document = yield* fs.readFileString(join(root, "passes", `${pass}.yaml`));
  const checked = yield* Effect.fromResult(readPass(document));
  const content = yield* fs.readFileString(join(root, "essays", `${essay}.md`));
  const { file, version } = yield* Files.use((files) =>
    files.writeAt(`${pass}/${essay}.md`, content),
  );
  return yield* startRun({
    fileId: file.id,
    versionId: version.id,
    reviewPassId: pass,
    pass: checked,
  });
});
