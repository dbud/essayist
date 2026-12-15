import { CommandError } from "@essayist/cli";
import { Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { formatRun } from "#/format.ts";
import { type ReviewRef, runEssay } from "#/runs.ts";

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
      Flag.withDescription(
        "Claude model for every step, `pass` for the models the pass sets, or `stub`.",
      ),
      Flag.withDefault("stub"),
    ),
    reviews: Flag.String("review").pipe(
      Flag.mapTryCatch(parseReview, () => "expected <pass>@<model>"),
      Flag.atLeast(0),
      Flag.withDescription(
        "A review of the essay the pass reads, as `<pass>@<model>`; repeat it for several.",
      ),
    ),
    attachments: Flag.String("attach").pipe(
      Flag.atLeast(0),
      Flag.withDescription("A file of the folder the pass reads; repeat it for several."),
    ),
  },
  Effect.fn("run")(function* (target) {
    const finished = yield* runEssay(target);
    yield* Console.log(formatRun(finished));
    if (finished.run.status === "failed") {
      return yield* new CommandError({ message: "the run failed" });
    }
  }),
).pipe(Command.withDescription("Run a pass on an essay, in the workspace of an experiment."));

/** Splits `<pass>@<model>` at the last `@`. */
function parseReview(text: string): ReviewRef {
  const at = text.lastIndexOf("@");
  if (at <= 0 || at === text.length - 1) throw new Error(`not <pass>@<model>: ${text}`);
  return { pass: text.slice(0, at), model: text.slice(at + 1) };
}
