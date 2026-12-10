import { CommandError } from "@essayist/cli";
import { Effect, Layer, Schema } from "effect";
import { McpServer, Tool, Toolkit } from "effect/ai";

import { formatProgress, formatReview } from "#/format.ts";
import { listReviews, reviewEssay, ReviewTarget } from "#/reviews.ts";
import type { HarnessServices } from "#/services.ts";

const Run = Tool.make("run", {
  description: "Reviews an essay with a pass, and returns the marks and the result of the review.",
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

const Tools = Toolkit.make(Run, Status);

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
