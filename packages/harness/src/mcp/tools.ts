import { CommandError } from "@essayist/cli";
import { Effect, Layer, Schema } from "effect";
import { McpServer, Tool, Toolkit } from "effect/ai";

import { formatProgress, formatRun } from "#/format.ts";
import { loadLatestRun, listRuns, runEssay, RunTarget } from "#/runs.ts";
import type { HarnessServices } from "#/services.ts";

const Run = Tool.make("run", {
  description:
    "Runs a pass on an essay, with the reviews and files it reads, and returns the finished run.",
  parameters: RunTarget,
  success: Schema.String,
  failure: CommandError,
}).annotate(Tool.Destructive, false);

const Status = Tool.make("status", {
  description: "Shows the runs of an experiment, newest first, with the state of each step.",
  parameters: Schema.Struct({
    experiment: Schema.NonEmptyString.annotate({ description: "Name of the experiment." }),
  }),
  success: Schema.String,
  failure: CommandError,
}).annotate(Tool.Readonly, true);

const Results = Tool.make("results", {
  description:
    "Shows the latest run of a pass on an essay again, with the marks of each step, the " +
    "rejected marks and why, and the replies that did not fit the schema.",
  parameters: RunTarget,
  success: Schema.String,
  failure: CommandError,
}).annotate(Tool.Readonly, true);

const Tools = Toolkit.make(Run, Status, Results);

const layerHandlers = Tools.toLayer(
  Effect.gen(function* () {
    const services = yield* Effect.context<HarnessServices>();

    const respond = <E extends { readonly message: string }>(
      text: Effect.Effect<string, E, HarnessServices>,
    ) =>
      text.pipe(
        Effect.mapError(({ message }) => new CommandError({ message })),
        Effect.provide(services),
      );

    return {
      run: (target) => respond(Effect.map(runEssay(target), formatRun)),
      results: (target) => respond(Effect.map(loadLatestRun(target), formatRun)),
      status: ({ experiment }) =>
        respond(Effect.map(listRuns(experiment), (runs) => runs.map(formatProgress).join("\n\n"))),
    };
  }),
);

export const layerTools: Layer.Layer<never, never, HarnessServices | McpServer.McpServer> =
  McpServer.toolkit(Tools).pipe(Layer.provide(layerHandlers));
