import { CommandError } from "@essayist/cli";
import { Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { formatRun } from "#/format.ts";
import { runEssay } from "#/runs.ts";

export const run = Command.make(
  "run",
  {
    experiment: Argument.String("experiment").pipe(
      Argument.withDescription("Name of the experiment; created by its first run."),
    ),
    pass: Argument.String("pass").pipe(
      Argument.withDescription("File name of the pass in `passes/`, without `.yaml`."),
    ),
    essay: Argument.String("essay").pipe(
      Argument.withDescription("File name of the essay in `essays/`, without `.md`."),
    ),
    model: Flag.String("model").pipe(
      Flag.withDescription("Claude model for every step, or `stub`."),
      Flag.withDefault("stub"),
    ),
  },
  Effect.fn("run")(function* (target) {
    const finished = yield* runEssay(target);
    yield* Console.log(formatRun(finished));
    if (finished.run.status === "failed") {
      return yield* new CommandError({ message: "the run failed" });
    }
  }),
).pipe(Command.withDescription("Review an essay with a pass, in the workspace of an experiment."));
