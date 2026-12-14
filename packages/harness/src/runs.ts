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
      "Claude model for every step: `sonnet`, `opus`, `haiku` or a full name. `stub` places " +
      "made-up marks without asking a model.",
  }),
});
export type RunTarget = typeof RunTarget.Type;

/**
 * Starts a run of a pass and a model on an essay. The essay is stored per pass and model, so
 * different ones can run on it at the same time. A missing file or an invalid pass fails before the
 * experiment is created.
 */
export const startEssayRun = Effect.fn("startEssayRun")(function* (target: RunTarget) {
  const folder = yield* Folder;
  const pass = withModel(yield* folder.readPass(target.pass), target.model);
  const { content, brief } = yield* folder.readEssay(target.essay);
  return yield* Files.use((files) => files.writeAt(runPath(target), content, brief)).pipe(
    Effect.flatMap(({ file, version }) =>
      startRun({ fileId: file.id, versionId: version.id, reviewPassId: target.pass, pass }),
    ),
    inExperiment(target.experiment),
  );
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

/** The latest run of a pass and a model on an essay. */
export const loadLatestRun = Effect.fn("loadLatestRun")(function* (target: RunTarget) {
  const experiment = yield* getExperiment(target.experiment);
  return yield* Effect.gen(function* () {
    const file = yield* Files.use((files) => files.getFileAt(runPath(target)));
    const runs = yield* ReviewRuns.use((store) => store.listRuns(file.id));
    const latest = yield* Effect.fromNullishOr(runs.at(0));
    return yield* loadRun(latest.id);
  }).pipe(
    Effect.catchTag(["FileMissingError", "NoSuchElementError"], () =>
      Effect.fail(
        new CommandError({
          message: `no run at ${runPath(target)} in "${target.experiment}"`,
        }),
      ),
    ),
    Effect.provideService(WorkspaceId, { wsId: experiment.id }),
  );
});

const runPath = ({ pass, model, essay }: RunTarget) => `${pass}/${model}/${essay}.md`;

/** The runs of an experiment with their progress, newest first. */
export const listRuns = Effect.fn("listRuns")(function* (experiment: string) {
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
