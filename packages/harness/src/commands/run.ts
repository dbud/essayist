import { Command } from "@cliffy/command";
import { setFailed } from "@essayist/cli";
import { Console, Effect } from "effect";

import { inExperiment } from "#/experiments.ts";
import { type HarnessGlobals, runHarness } from "#/harness.ts";
import { formatRun } from "#/report.ts";
import { reviewEssay } from "#/runs.ts";

export const run = new Command<HarnessGlobals>()
  .description("Review an essay with a pass, in the workspace of an experiment.")
  .arguments("<experiment:string> <pass:string> <essay:string>")
  .action(({ folder }, experiment: string, pass: string, essay: string) => {
    const review = Effect.gen(function* () {
      const settled = yield* reviewEssay(folder, { pass, essay });
      yield* Console.log(formatRun(settled.run, settled.marks));
      if (settled.run.status === "failed") yield* setFailed;
    }).pipe(inExperiment(experiment));
    return runHarness(folder, review);
  });
