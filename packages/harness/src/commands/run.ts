import { Command } from "@cliffy/command";
import { setFailed } from "@essayist/cli";
import { LocalDrivers, Marks, ReviewRuns } from "@essayist/core";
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
      const { id } = yield* reviewEssay(folder, { pass, essay });
      yield* LocalDrivers.use((drivers) => drivers.join(id));
      const settled = yield* ReviewRuns.use((runs) => runs.getRun(id));
      const marks = yield* Marks.use((store) => store.ofRun(id));
      yield* Console.log(formatRun(settled, marks));
      if (settled.status === "failed") yield* setFailed;
    }).pipe(inExperiment(experiment));
    return runHarness(folder, review);
  });
