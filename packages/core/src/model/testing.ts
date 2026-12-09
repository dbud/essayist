import { Effect, Layer } from "effect";

import { type ModelReply, ModelProvider, ModelProviderError } from "./provider.ts";
import { ModelClient } from "./service.ts";

/** A reply, from the model "m/a" by default, or a failure. */
export type FakeRound =
  | (Omit<ModelReply, "model"> & { readonly model?: string })
  | ModelProviderError;

export const providerError = (message: string, { retryable }: { readonly retryable: boolean }) =>
  new ModelProviderError({ cause: new Error(message), retryable });

/**
 * `ModelClient` over a provider that replays `rounds` in order and then repeats the last. Without
 * rounds, any call is a defect. `prompts` collects the prompt of each request.
 */
export function createFakeModel(rounds: readonly FakeRound[]): {
  model: Layer.Layer<ModelClient>;
  prompts: string[];
} {
  const prompts: string[] = [];
  const provider = Layer.succeed(ModelProvider, {
    complete: ({ prompt }) => {
      prompts.push(prompt);
      const round = rounds[prompts.length - 1] ?? rounds.at(-1);
      if (round === undefined) return Effect.die(new Error("unexpected model call"));
      return round instanceof ModelProviderError
        ? Effect.fail(round)
        : Effect.succeed({ model: "m/a", ...round });
    },
  });
  return { model: Layer.provide(ModelClient.layer, provider), prompts };
}
