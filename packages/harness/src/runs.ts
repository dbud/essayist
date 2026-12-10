import { Files, LocalDrivers, Marks, ReviewRuns, startRun } from "@essayist/core";
import { Effect } from "effect";

import { inExperiment } from "./experiments.ts";
import { Folder } from "./folder.ts";

export interface ReviewTarget {
  readonly experiment: string;
  readonly pass: string;
  readonly essay: string;
}

/**
 * Starts a review of an essay with a pass. The essay is stored per pass, so different passes can
 * review it at the same time. A missing file or an invalid pass fails before the experiment is
 * created.
 */
export const startEssayReview = Effect.fn("startEssayReview")(function* (target: ReviewTarget) {
  const folder = yield* Folder;
  const pass = yield* folder.pass(target.pass);
  const essay = yield* folder.essay(target.essay);
  return yield* Files.use((files) =>
    files.writeAt(`${target.pass}/${target.essay}.md`, essay),
  ).pipe(
    Effect.flatMap(({ file, version }) =>
      startRun({ fileId: file.id, versionId: version.id, reviewPassId: target.pass, pass }),
    ),
    inExperiment(target.experiment),
  );
});

/** Starts a review with `startEssayReview` and waits for it to finish. */
export const reviewEssay = Effect.fn("reviewEssay")(function* (target: ReviewTarget) {
  const { id } = yield* startEssayReview(target);
  yield* LocalDrivers.use((drivers) => drivers.join(id));
  return yield* Effect.all({
    run: ReviewRuns.use((runs) => runs.getRun(id)),
    marks: Marks.use((store) => store.ofRun(id)),
  }).pipe(inExperiment(target.experiment));
});
