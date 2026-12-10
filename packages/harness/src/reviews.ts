import { CommandError } from "@essayist/cli";
import {
  Files,
  loadProgressFeed,
  loadRunReport,
  LocalDrivers,
  ReviewRuns,
  startRun,
  WorkspaceId,
} from "@essayist/core";
import { Effect, Schema } from "effect";

import { findExperiment, inExperiment } from "./experiments.ts";
import { Folder } from "./folder.ts";

export const ReviewTarget = Schema.Struct({
  experiment: Schema.NonEmptyString.annotate({
    description: "Name of a group of runs to compare. A new name starts a new experiment.",
  }),
  pass: Schema.NonEmptyString.annotate({
    description: "File name of the pass in `passes/`, without `.yaml`.",
  }),
  essay: Schema.NonEmptyString.annotate({
    description: "File name of the essay in `essays/`, without `.md`.",
  }),
});
export type ReviewTarget = typeof ReviewTarget.Type;

/**
 * Starts a review of an essay with a pass. The essay is stored per pass, so different passes can
 * review it at the same time. A missing file or an invalid pass fails before the experiment is
 * created.
 */
export const startReview = Effect.fn("startReview")(function* (target: ReviewTarget) {
  const folder = yield* Folder;
  const pass = yield* folder.pass(target.pass);
  const essay = yield* folder.essay(target.essay);
  return yield* Files.use((files) => files.writeAt(essayPath(target), essay)).pipe(
    Effect.flatMap(({ file, version }) =>
      startRun({ fileId: file.id, versionId: version.id, reviewPassId: target.pass, pass }),
    ),
    inExperiment(target.experiment),
  );
});

const loadReview = Effect.fn("loadReview")(function* (runId: string) {
  const run = yield* ReviewRuns.use((runs) => runs.getRun(runId));
  return { run, report: yield* loadRunReport(run) };
});

/** Starts a review with `startReview` and waits for it to finish. */
export const reviewEssay = Effect.fn("reviewEssay")(function* (target: ReviewTarget) {
  const { id } = yield* startReview(target);
  yield* LocalDrivers.use((drivers) => drivers.join(id));
  return yield* loadReview(id).pipe(inExperiment(target.experiment));
});

/** The latest review of an essay with a pass. */
export const latestReview = Effect.fn("latestReview")(function* (target: ReviewTarget) {
  const experiment = yield* findExperiment(target.experiment);
  return yield* Effect.gen(function* () {
    const file = yield* Files.use((files) => files.fileAt(essayPath(target)));
    const runs = yield* ReviewRuns.use((store) => store.listRuns(file.id));
    const latest = yield* Effect.fromNullishOr(runs.at(0));
    return yield* loadReview(latest.id);
  }).pipe(
    Effect.catchTag(["FileMissingError", "NoSuchElementError"], () =>
      Effect.fail(
        new CommandError({
          message: `no review of "${target.essay}" with "${target.pass}" in "${target.experiment}"`,
        }),
      ),
    ),
    Effect.provideService(WorkspaceId, { wsId: experiment.id }),
  );
});

const essayPath = ({ pass, essay }: ReviewTarget) => `${pass}/${essay}.md`;

/** The reviews of an experiment with their progress, newest first. */
export const listReviews = Effect.fn("listReviews")(function* (experiment: string) {
  const { id } = yield* findExperiment(experiment);
  return yield* ReviewRuns.use((store) => store.listRuns()).pipe(
    Effect.flatMap(
      Effect.forEach((run) =>
        Effect.gen(function* () {
          const { path } = yield* Files.use((files) => files.file(run.fileId));
          const { progress } = yield* loadProgressFeed(run);
          return { run, path, progress };
        }),
      ),
    ),
    Effect.provideService(WorkspaceId, { wsId: id }),
  );
});
