import { join } from "node:path";

import { Files, LocalDrivers, Marks, readPass, ReviewRuns, startRun } from "@essayist/core";
import { Effect, FileSystem } from "effect";

import { inExperiment } from "./experiments.ts";

export interface ReviewTarget {
  readonly experiment: string;
  readonly pass: string;
  readonly essay: string;
}

const readTarget = Effect.fn("readTarget")(function* (root: string, { pass, essay }: ReviewTarget) {
  const fs = yield* FileSystem.FileSystem;
  const document = yield* fs.readFileString(join(root, "passes", `${pass}.yaml`));
  return {
    pass: yield* Effect.fromResult(readPass(document)),
    content: yield* fs.readFileString(join(root, "essays", `${essay}.md`)),
  };
});

/**
 * Starts a review of `essays/<essay>.md` with `passes/<pass>.yaml`. The essay is stored per pass,
 * so different passes can review it at the same time. A missing file or an invalid pass fails
 * before the experiment is created.
 */
export const startEssayReview = Effect.fn("startEssayReview")(function* (
  root: string,
  target: ReviewTarget,
) {
  const { pass, content } = yield* readTarget(root, target);
  return yield* Files.use((files) =>
    files.writeAt(`${target.pass}/${target.essay}.md`, content),
  ).pipe(
    Effect.flatMap(({ file, version }) =>
      startRun({ fileId: file.id, versionId: version.id, reviewPassId: target.pass, pass }),
    ),
    inExperiment(target.experiment),
  );
});

/** Starts a review with `startEssayReview` and waits for it to finish. */
export const reviewEssay = Effect.fn("reviewEssay")(function* (root: string, target: ReviewTarget) {
  const { id } = yield* startEssayReview(root, target);
  yield* LocalDrivers.use((drivers) => drivers.join(id));
  return yield* Effect.all({
    run: ReviewRuns.use((runs) => runs.getRun(id)),
    marks: Marks.use((store) => store.ofRun(id)),
  }).pipe(inExperiment(target.experiment));
});
