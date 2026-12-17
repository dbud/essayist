import type { Generated } from "@effect/ai-openrouter";
import {
  OpenRouterClient,
  layer as openRouterClientLayer,
} from "@effect/ai-openrouter/OpenRouterClient";
import { Effect, Layer, Redacted } from "effect";
import { AiError, InvalidOutputError } from "effect/ai/AiError";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import { type ModelCallUsage, ModelProvider, ModelProviderError } from "./provider.ts";

const REQUEST_TIMEOUT_MS = 5 * 60_000;

type ChatReply = typeof Generated.SendChatCompletionRequest200.Type;

const layerProvider: Layer.Layer<ModelProvider, never, OpenRouterClient> = Layer.effect(
  ModelProvider,
  Effect.gen(function* () {
    const client = yield* OpenRouterClient;
    return ModelProvider.of({
      complete: Effect.fn("ModelProvider.complete")(
        function* ({ models, effort, system, prompt }) {
          const messages = [
            ...(system === "" ? [] : [{ role: "system" as const, content: system }]),
            { role: "user" as const, content: prompt },
          ];
          const [body] = yield* client
            .createChatCompletion({
              models,
              messages,
              ...(effort !== undefined ? { reasoning: { effort } } : {}),
            })
            .pipe(Effect.timeout(REQUEST_TIMEOUT_MS));
          const message = body.choices[0]?.message;
          const text = contentOf(message);
          if (text === undefined) return yield* Effect.fail(noContent());
          const reasoning = message?.reasoning ?? undefined;
          const usage = usageOf(body.usage);
          return {
            text,
            model: body.model,
            ...(reasoning !== undefined ? { reasoning } : {}),
            ...(usage !== undefined ? { usage } : {}),
          };
        },
        Effect.mapError(
          (cause) =>
            new ModelProviderError({
              cause,
              // the only other failure is a timeout
              retryable: cause instanceof AiError ? cause.isRetryable : true,
            }),
        ),
      ),
    });
  }),
);

/** `ModelProvider` over OpenRouter, through the fetch client of the platform. */
export function layerOpenRouter(apiKey: string): Layer.Layer<ModelProvider> {
  return layerProvider.pipe(
    Layer.provide(openRouterClientLayer({ apiKey: Redacted.make(apiKey) })),
    Layer.provide(FetchHttpClient.layer),
  );
}

function noContent(): AiError {
  return new AiError({
    module: "@essayist/core",
    method: "createChatCompletion",
    reason: new InvalidOutputError({ description: "the reply has no message content" }),
  });
}

/** Text of a message, whose content is a string, a list of parts, or null. */
function contentOf(
  message: ChatReply["choices"][number]["message"] | undefined,
): string | undefined {
  const content = message?.content;
  if (typeof content === "string") {
    return content === "" ? undefined : content;
  }
  if (Array.isArray(content)) {
    const text = content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("");
    return text === "" ? undefined : text;
  }
  return undefined;
}

function usageOf(usage: ChatReply["usage"]): ModelCallUsage | undefined {
  if (usage === undefined) return undefined;
  const cachedTokens = usage.prompt_tokens_details?.cached_tokens;
  const reasoningTokens = usage.completion_tokens_details?.reasoning_tokens;
  return {
    inputTokens: usage.prompt_tokens,
    outputTokens: usage.completion_tokens,
    ...(typeof cachedTokens === "number" ? { cachedTokens } : {}),
    ...(typeof reasoningTokens === "number" ? { reasoningTokens } : {}),
    ...(typeof usage.cost === "number" ? { cost: usage.cost } : {}),
  };
}
