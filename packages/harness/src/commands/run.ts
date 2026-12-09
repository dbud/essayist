import { Command } from "@cliffy/command";
import { Marks, noopObserver, resumeReviewRun } from "@essayist/core";
import { Console, Effect } from "effect";

import { inExperiment } from "#/experiments.ts";
import { type HarnessGlobals, runHarness, setFailed } from "#/harness.ts";
import { formatRun } from "#/report.ts";
import { startRun } from "#/runs.ts";

export const run = new Command<HarnessGlobals>()
  .description("Review an essay with a pass, in the workspace of an experiment.")
  .arguments("<experiment:string> <pass:string> <essay:string>")
  .action(({ folder }, experiment: string, pass: string, essay: string) => {
    const review = Effect.gen(function* () {
      const started = yield* startRun(folder, { pass, essay });
      const settled = yield* resumeReviewRun(started.id, noopObserver);
      const marks = yield* Marks.use((store) => store.ofRun(settled.id));
      yield* Console.log(formatRun(settled, marks));
      if (settled.status === "failed") yield* setFailed;
    });
    return runHarness(folder, inExperiment(experiment, review));
  });
