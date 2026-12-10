import { join } from "node:path";

import { Files, LocalDrivers, Marks, readPass, ReviewRuns, startRun } from "@essayist/core";
import { Effect, FileSystem } from "effect";

export interface ReviewTarget {
  readonly pass: string;
  readonly essay: string;
}

/**
 * Starts a review of `essays/<essay>.md` with `passes/<pass>.yaml`. The essay is stored per pass,
 * so different passes can review it at the same time.
 */
export const startEssayReview = Effect.fn("startEssayReview")(function* (
  root: string,
  { pass, essay }: ReviewTarget,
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

/** Starts a review with `startEssayReview` and waits for it to finish. */
export const reviewEssay = Effect.fn("reviewEssay")(function* (root: string, target: ReviewTarget) {
  const { id } = yield* startEssayReview(root, target);
  yield* LocalDrivers.use((drivers) => drivers.join(id));
  const run = yield* ReviewRuns.use((runs) => runs.getRun(id));
  const marks = yield* Marks.use((store) => store.ofRun(id));
  return { run, marks };
});
