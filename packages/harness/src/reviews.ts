import { CommandError } from "@essayist/cli";
import {
  Files,
  loadProgressFeed,
  loadRunReport,
  LocalDrivers,
  ReviewRuns,
  startRun,
  withModel,
  WorkspaceId,
} from "@essayist/core";
import { Effect, Schema } from "effect";

import { getExperiment, inExperiment } from "./experiments.ts";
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
  model: Schema.NonEmptyString.annotate({
    description:
      "Claude model for every step: `sonnet`, `opus`, `haiku` or a full name. `stub` places " +
      "made-up marks without asking a model.",
  }),
});
export type ReviewTarget = typeof ReviewTarget.Type;

/**
 * Starts a review of an essay with a pass and a model. The essay is stored per pass and model, so
 * different ones can review it at the same time. A missing file or an invalid pass fails before the
 * experiment is created.
 */
export const startReview = Effect.fn("startReview")(function* (target: ReviewTarget) {
  const folder = yield* Folder;
  const pass = withModel(yield* folder.pass(target.pass), target.model);
  const { content, brief } = yield* folder.essay(target.essay);
  return yield* Files.use((files) => files.writeAt(essayPath(target), content, brief)).pipe(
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

/** The latest review of an essay with a pass and a model. */
export const loadLatestReview = Effect.fn("loadLatestReview")(function* (target: ReviewTarget) {
  const experiment = yield* getExperiment(target.experiment);
  return yield* Effect.gen(function* () {
    const file = yield* Files.use((files) => files.getFileAt(essayPath(target)));
    const runs = yield* ReviewRuns.use((store) => store.listRuns(file.id));
    const latest = yield* Effect.fromNullishOr(runs.at(0));
    return yield* loadReview(latest.id);
  }).pipe(
    Effect.catchTag(["FileMissingError", "NoSuchElementError"], () =>
      Effect.fail(
        new CommandError({
          message: `no review at ${essayPath(target)} in "${target.experiment}"`,
        }),
      ),
    ),
    Effect.provideService(WorkspaceId, { wsId: experiment.id }),
  );
});

const essayPath = ({ pass, model, essay }: ReviewTarget) => `${pass}/${model}/${essay}.md`;

/** The reviews of an experiment with their progress, newest first. */
export const listReviews = Effect.fn("listReviews")(function* (experiment: string) {
  const { id } = yield* getExperiment(experiment);
  return yield* ReviewRuns.use((store) => store.listRuns()).pipe(
    Effect.flatMap(
      Effect.forEach((run) =>
        Effect.gen(function* () {
          const { path } = yield* Files.use((files) => files.getFile(run.fileId));
          const { progress } = yield* loadProgressFeed(run);
          return { run, path, progress };
        }),
      ),
    ),
    Effect.provideService(WorkspaceId, { wsId: id }),
  );
});
