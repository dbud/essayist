import { join } from "node:path";

import {
  type FileMissingError,
  type FilePathError,
  Files,
  type FileTooLargeError,
  type PassInvalidError,
  readPass,
  type ReviewRun,
  type ReviewRunActiveError,
  type ReviewRuns,
  type RunDrivers,
  startRun,
  type WorkspaceId,
} from "@essayist/core";
import { Effect, FileSystem, type PlatformError } from "effect";

export type ReviewEssayError =
  | FileMissingError
  | FilePathError
  | FileTooLargeError
  | PassInvalidError
  | PlatformError.PlatformError
  | ReviewRunActiveError;

/**
 * Starts a review of `essays/<essay>.md` with `passes/<pass>.yaml`. The essay is stored per pass,
 * so different passes can review it at the same time.
 */
export function reviewEssay(
  root: string,
  { pass, essay }: { readonly pass: string; readonly essay: string },
): Effect.Effect<
  ReviewRun,
  ReviewEssayError,
  Files | FileSystem.FileSystem | ReviewRuns | RunDrivers | WorkspaceId
> {
  return Effect.gen(function* () {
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
}
