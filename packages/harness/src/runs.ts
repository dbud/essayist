import { CommandError } from "@essayist/cli";
import {
  Files,
  loadProgressFeed,
  loadRunReport,
  LocalDrivers,
  ReviewRuns,
  type RunInputValues,
  startRun,
  withModel,
} from "@essayist/core";
import { Effect, Equal, Schema } from "effect";

import { inExistingExperiment, inExperiment } from "./experiments.ts";
import { type Essay, Folder } from "./folder.ts";

/** A review of the essay of a target: the latest run of a pass and a model on it. */
export const ReviewRef = Schema.Struct({
  pass: Schema.NonEmptyString.annotate({ description: "File name of the pass of the review." }),
  model: Schema.NonEmptyString.annotate({ description: "Model of the review." }),
});
export type ReviewRef = typeof ReviewRef.Type;

/** The model name that keeps the models the pass sets for each step. */
export const PASS_MODELS = "pass";

export const RunTarget = Schema.Struct({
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
      "Claude model for every step: `sonnet`, `opus`, `haiku` or a full name. `pass` keeps the " +
      "models the pass sets for each step. `stub` places made-up marks without asking a model.",
  }),
  reviews: Schema.optionalKey(
    Schema.Array(ReviewRef).annotate({
      description:
        "Reviews of the essay in this experiment, in the order of `{{reviews}}` in the pass. " +
        "Each is the latest run of its pass and model.",
    }),
  ),
  attachments: Schema.optionalKey(
    Schema.Array(Schema.NonEmptyString).annotate({
      description:
        "Paths of files in the lab folder, such as `rubric.md`, in the order of " +
        "`{{attachments}}` in the pass.",
    }),
  ),
});
export type RunTarget = typeof RunTarget.Type;

/**
 * Starts a run of a pass and a model on an essay. The essay is stored per pass, model and the
 * reviews it reads, so different ones can run on it at the same time. Each attachment is written
 * to the workspace at its path in the folder. A missing file, an invalid pass, or a review not
 * completed or of another text fails before the experiment is created or changed.
 */
export const startEssayRun = Effect.fn("startEssayRun")(function* (target: RunTarget) {
  const folder = yield* Folder;
  const checked = yield* folder.readPass(target.pass);
  const pass = target.model === PASS_MODELS ? checked : withModel(checked, target.model);
  const essay = yield* folder.readEssay(target.essay);
  const attachments = yield* Effect.forEach(target.attachments ?? [], (path) =>
    Effect.map(folder.readFile(path), (content) => ({ path, content })),
  );
  const reviews = yield* Effect.forEach(target.reviews ?? [], (review) =>
    getReviewRunId({ ...review, experiment: target.experiment, essay: target.essay }, essay),
  );
  return yield* Effect.gen(function* () {
    const files = yield* Files;
    const inputs = {
      attachments: yield* Effect.forEach(attachments, ({ path, content }) =>
        Effect.map(files.writeAt(path, content), ({ file, version }) => ({
          fileId: file.id,
          versionId: version.id,
        })),
      ),
      reviews,
    } satisfies Required<RunInputValues>;
    const { file, version } = yield* files.writeAt(runPath(target), essay.content, essay.brief);
    return yield* startRun({
      fileId: file.id,
      versionId: version.id,
      reviewPassId: target.pass,
      pass,
      inputs,
    });
  }).pipe(inExperiment(target.experiment));
});

/**
 * The id of the latest run of a review. Fails unless the run is completed and reviewed the essay as
 * it is now.
 */
const getReviewRunId = Effect.fn("getReviewRunId")(function* (review: RunTarget, essay: Essay) {
  return yield* Effect.gen(function* () {
    const run = yield* getLatestRun(review);
    if (run.status !== "completed") {
      return yield* new CommandError({
        message: `the run at ${runPath(review)} is ${run.status}, not completed`,
      });
    }
    const version = yield* Files.use((files) => files.read(run.fileId, run.versionId));
    if (version.content !== essay.content || !Equal.equals(version.brief, essay.brief)) {
      return yield* new CommandError({
        message: `the run at ${runPath(review)} is of another text or brief of the essay; run it again`,
      });
    }
    return run.id;
  }).pipe(inExistingExperiment(review.experiment));
});

const loadRun = Effect.fn("loadRun")(function* (runId: string) {
  const run = yield* ReviewRuns.use((runs) => runs.getRun(runId));
  return { run, report: yield* loadRunReport(run) };
});

/** Starts a run with `startEssayRun` and waits for it to finish. */
export const runEssay = Effect.fn("runEssay")(function* (target: RunTarget) {
  const { id } = yield* startEssayRun(target);
  yield* LocalDrivers.use((drivers) => drivers.join(id));
  return yield* loadRun(id).pipe(inExperiment(target.experiment));
});

/** The latest run of a target. */
export const loadLatestRun = Effect.fn("loadLatestRun")(function* (target: RunTarget) {
  return yield* getLatestRun(target).pipe(
    Effect.flatMap(({ id }) => loadRun(id)),
    inExistingExperiment(target.experiment),
  );
});

const getLatestRun = Effect.fn("getLatestRun")(function* (target: RunTarget) {
  return yield* Effect.gen(function* () {
    const file = yield* Files.use((files) => files.getFileAt(runPath(target)));
    const runs = yield* ReviewRuns.use((store) => store.listRuns(file.id));
    return yield* Effect.fromNullishOr(runs.at(0));
  }).pipe(
    Effect.catchTag(["FileMissingError", "NoSuchElementError"], () =>
      Effect.fail(
        new CommandError({ message: `no run at ${runPath(target)} in "${target.experiment}"` }),
      ),
    ),
  );
});

/** The path of the essay of a target, with a folder for the reviews it reads. */
const runPath = ({ pass, model, essay, reviews = [] }: RunTarget) =>
  [
    pass,
    model,
    ...(reviews.length > 0 ? [reviews.map(reviewName).join("+")] : []),
    `${essay}.md`,
  ].join("/");

/** A review as `<pass>@<model>`. */
const reviewName = ({ pass, model }: ReviewRef) => `${pass}@${model}`;

/** The runs of an experiment with their progress, newest first. */
export const listRuns = Effect.fn("listRuns")(function* (experiment: string) {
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
    inExistingExperiment(experiment),
  );
});
