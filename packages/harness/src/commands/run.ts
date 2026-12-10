import { Command } from "@cliffy/command";
import { setFailed } from "@essayist/cli";
import { Console, Effect } from "effect";

import { formatReview } from "#/format.ts";
import { reviewEssay } from "#/reviews.ts";

import { type HarnessGlobals, runHarness } from "./harness.ts";

export const run = new Command<HarnessGlobals>()
  .description("Review an essay with a pass, in the workspace of an experiment.")
  .arguments("<experiment:string> <pass:string> <essay:string>")
  .option("--model <model:string>", "Claude model for every step, or `stub`.", {
    default: "stub",
  })
  .action(({ model, ...globals }, experiment: string, pass: string, essay: string) => {
    const review = Effect.gen(function* () {
      const finished = yield* reviewEssay({ experiment, pass, essay, model });
      yield* Console.log(formatReview(finished));
      if (finished.run.status === "failed") yield* setFailed;
    });
    return runHarness(globals, review);
  });
