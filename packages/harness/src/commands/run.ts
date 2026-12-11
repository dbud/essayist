import { CommandError } from "@essayist/cli";
import { Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { formatReview } from "#/format.ts";
import { reviewEssay } from "#/reviews.ts";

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
    const finished = yield* reviewEssay(target);
    yield* Console.log(formatReview(finished));
    if (finished.run.status === "failed") {
      return yield* new CommandError({ message: "the review failed" });
    }
  }),
).pipe(Command.withDescription("Review an essay with a pass, in the workspace of an experiment."));
