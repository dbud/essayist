import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  compilePass,
  type FileMissingError,
  type FilePathError,
  Files,
  type FileTooLargeError,
  type PassInvalidError,
  readPass,
  type ReviewRun,
  type ReviewRunActiveError,
  ReviewRuns,
  type WorkspaceId,
} from "@essayist/core";
import { Data, Effect } from "effect";

/** A pass or essay file is missing or unreadable. */
export class SourceFileError extends Data.TaggedError("SourceFileError")<{
  readonly message: string;
}> {}

export type StartRunError =
  | FileMissingError
  | FilePathError
  | FileTooLargeError
  | PassInvalidError
  | ReviewRunActiveError
  | SourceFileError;

/**
 * Starts a run of `passes/<pass>.yaml` on `essays/<essay>.md`. The essay is stored per pass, so
 * different passes can review it at the same time.
 */
export function startRun(
  root: string,
  { pass, essay }: { readonly pass: string; readonly essay: string },
): Effect.Effect<ReviewRun, StartRunError, Files | ReviewRuns | WorkspaceId> {
  return Effect.gen(function* () {
    const document = yield* readText(join(root, "passes", `${pass}.yaml`));
    const compiled = compilePass(yield* Effect.fromResult(readPass(document)));
    const content = yield* readText(join(root, "essays", `${essay}.md`));
    const version = yield* saveIfChanged(`${pass}/${essay}.md`, content);
    return yield* ReviewRuns.use((runs) =>
      runs.createRun({ ...version, reviewPassId: pass, compiled }),
    );
  });
}

/** Returns the latest version when it already has this content. */
function saveIfChanged(path: string, content: string) {
  return Effect.gen(function* () {
    const files = yield* Files;
    const latest = yield* files.fileAt(path).pipe(
      Effect.flatMap((file) => files.read(file.id)),
      Effect.catchTag("FileMissingError", () => Effect.succeed(undefined)),
    );
    if (latest?.content === content) return { fileId: latest.fileId, versionId: latest.id };
    const { file, version } = yield* files.writeAt(path, content);
    return { fileId: file.id, versionId: version.id };
  });
}

function readText(path: string) {
  return Effect.try({
    try: () => readFileSync(path, "utf8"),
    catch: (cause) =>
      new SourceFileError({
        message: `cannot read ${path}: ${cause instanceof Error ? cause.message : String(cause)}`,
      }),
  });
}
