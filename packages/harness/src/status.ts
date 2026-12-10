import { CommandError } from "@essayist/cli";
import { Files, loadProgressFeed, ReviewRuns, WorkspaceId } from "@essayist/core";
import { Effect } from "effect";

import { listExperiments } from "./experiments.ts";

/** The runs of an experiment with their progress, newest first. */
export const experimentStatus = Effect.fn("experimentStatus")(function* (name: string) {
  const experiments = yield* listExperiments;
  const experiment = experiments.find((workspace) => workspace.name === name);
  if (experiment === undefined) {
    const known = experiments.map((workspace) => workspace.name).join(", ") || "none";
    return yield* new CommandError({ message: `no experiment "${name}", known: ${known}` });
  }
  return yield* Effect.gen(function* () {
    const runs = yield* ReviewRuns.use((store) => store.listRuns());
    return yield* Effect.forEach(runs, (run) =>
      Effect.all({
        run: Effect.succeed(run),
        file: Files.use((files) => files.file(run.fileId)),
        feed: loadProgressFeed(run),
      }),
    );
  }).pipe(Effect.provideService(WorkspaceId, { wsId: experiment.id }));
});
