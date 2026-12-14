import { CommandError } from "@essayist/cli";
import { Effect, Layer, Schema } from "effect";
import { McpServer, Tool, Toolkit } from "effect/ai";

import { formatProgress, formatReview } from "#/format.ts";
import { loadLatestReview, listReviews, reviewEssay, ReviewTarget } from "#/reviews.ts";
import type { HarnessServices } from "#/services.ts";

const Run = Tool.make("run", {
  description: "Reviews an essay with a pass, and returns the finished review.",
  parameters: ReviewTarget,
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

const Results = Tool.make("results", {
  description:
    "Shows the latest review of an essay with a pass again, with the marks of each step, the " +
    "rejected marks and why, and the replies that did not fit the schema.",
  parameters: ReviewTarget,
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
      run: (target) => respond(Effect.map(reviewEssay(target), formatReview)),
      results: (target) => respond(Effect.map(loadLatestReview(target), formatReview)),
      status: ({ experiment }) =>
        respond(
          Effect.map(listReviews(experiment), (reviews) =>
            reviews.map(formatProgress).join("\n\n"),
          ),
        ),
    };
  }),
);

export const layerTools: Layer.Layer<never, never, HarnessServices | McpServer.McpServer> =
  McpServer.toolkit(Tools).pipe(Layer.provide(layerHandlers));
