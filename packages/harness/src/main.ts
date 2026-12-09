// Usage: pnpm harness <folder> run <experiment> <pass> <essay>

import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { Marks, noopObserver, resumeReviewRun, WorkspaceId } from "@essayist/core";
import { Console, Effect, References } from "effect";

import { experimentWorkspace } from "./experiments.ts";
import { formatRun } from "./report.ts";
import { startRun } from "./runs.ts";
import { layerHarness } from "./services.ts";

const [folder = "", command, experiment, pass, essay, ...rest] = process.argv.slice(2);
// pnpm runs the script in the package folder and sets INIT_CWD to the original folder
const root = resolve(process.env.INIT_CWD ?? process.cwd(), folder);

const setFailed = Effect.sync(() => {
  process.exitCode = 1;
});

const fail = (message: string) => Effect.andThen(Console.error(message), setFailed);

const review = Effect.gen(function* () {
  const started = yield* startRun(root, { pass, essay });
  const run = yield* resumeReviewRun(started.id, noopObserver);
  const marks = yield* Marks.use((store) => store.ofRun(run.id));
  yield* Console.log(formatRun(run, marks));
  if (run.status === "failed") yield* setFailed;
});

const reviewInExperiment = experimentWorkspace(experiment).pipe(
  Effect.flatMap((wsId) => Effect.provideService(review, WorkspaceId, { wsId })),
  Effect.catch((error) => fail(error.message)),
  Effect.provide(layerHarness(root)),
  Effect.provideService(References.MinimumLogLevel, "Warn"),
);

if (command !== "run" || essay === undefined || rest.length > 0) {
  await Effect.runPromise(fail("usage: pnpm harness <folder> run <experiment> <pass> <essay>"));
} else if (!existsSync(root)) {
  await Effect.runPromise(fail(`no folder ${root}`));
} else {
  await Effect.runPromise(reviewInExperiment);
}
