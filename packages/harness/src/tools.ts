import { CommandError } from "@essayist/cli";
import { Effect, type FileSystem, Layer, Schema } from "effect";
import { McpServer, Tool, Toolkit } from "effect/ai";

import { formatProgress, formatRun } from "./report.ts";
import { reviewEssay } from "./runs.ts";
import type { HarnessServices } from "./services.ts";
import { experimentStatus } from "./status.ts";

const Run = Tool.make("run", {
  description: "Reviews an essay with a pass, and returns the marks and the result of the review.",
  parameters: Schema.Struct({
    experiment: Schema.NonEmptyString.annotate({
      description: "Name of a group of runs to compare. A new name starts a new experiment.",
    }),
    pass: Schema.NonEmptyString.annotate({
      description: "File name of the pass in `passes/`, without `.yaml`.",
    }),
    essay: Schema.NonEmptyString.annotate({
      description: "File name of the essay in `essays/`, without `.md`.",
    }),
  }),
  success: Schema.String,
  failure: CommandError,
}).annotate(Tool.Destructive, false);

const Status = Tool.make("status", {
  description: "Shows the reviews of an experiment, newest first, with the state of each step.",
  parameters: Schema.Struct({
    experiment: Schema.NonEmptyString.annotate({ description: "Name of the experiment." }),
  }),
  success: Schema.String,
  failure: CommandError,
}).annotate(Tool.Readonly, true);

const Tools = Toolkit.make(Run, Status);

/** The MCP tools, working on the folder `root`. */
export function layerTools(
  root: string,
): Layer.Layer<never, never, FileSystem.FileSystem | HarnessServices | McpServer.McpServer> {
  const handlers = Tools.toLayer(
    Effect.gen(function* () {
      const services = yield* Effect.context<FileSystem.FileSystem | HarnessServices>();
      return {
        run: (target) =>
          reviewEssay(root, target).pipe(
            Effect.map(({ run, marks }) => formatRun(run, marks)),
            Effect.mapError(({ message }) => new CommandError({ message })),
            Effect.provide(services),
          ),
        status: ({ experiment }) =>
          experimentStatus(experiment).pipe(
            Effect.map((reviews) =>
              reviews
                .map(({ run, file, feed }) => formatProgress(run, file.path, feed.progress))
                .join("\n\n"),
            ),
            Effect.mapError(({ message }) => new CommandError({ message })),
            Effect.provide(services),
          ),
      };
    }),
  );
  return McpServer.toolkit(Tools).pipe(Layer.provide(handlers));
}
