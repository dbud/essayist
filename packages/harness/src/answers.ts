import { hash } from "node:crypto";

import {
  asMessage,
  ModelCallUsage,
  ModelProvider,
  ModelProviderError,
  type Prompt,
} from "@essayist/core";
import { Effect, Layer, Option, Schema } from "effect";
import { parse, stringify } from "yaml";

import { Folder } from "./folder.ts";

const Answer = Schema.Struct({
  /** The requested name, such as `opus`. */
  model: Schema.String,
  system: Schema.String,
  prompt: Schema.String,
  reply: Schema.Struct({
    /** The exact version that replied, such as `claude-opus-5-5`. */
    model: Schema.String,
    text: Schema.String,
    reasoning: Schema.optionalKey(Schema.String),
    usage: Schema.optionalKey(ModelCallUsage),
  }),
});

/** Equal for the same model and prompt, so a repeated request finds its stored answer. */
export const answerId = (model: string, { system, prompt }: Prompt) =>
  hash("sha256", JSON.stringify([model, system, prompt])).slice(0, 12);

/**
 * Stores each reply of a `ModelProvider` in the folder. Sending the same prompt to the same model
 * again returns the stored reply.
 */
export const layerStoredAnswers: Layer.Layer<ModelProvider, never, Folder | ModelProvider> =
  Layer.effect(
    ModelProvider,
    Effect.gen(function* () {
      const provider = yield* ModelProvider;
      const folder = yield* Folder;

      return ModelProvider.of({
        complete: Effect.fn("storedAnswer")(
          function* (request) {
            const { models, system, prompt } = request;
            const [model] = models;
            const id = answerId(model, { system, prompt });

            const stored = yield* folder.answer(id);
            if (Option.isSome(stored)) return (yield* decodeAnswer(id, stored.value)).reply;

            const reply = yield* provider.complete(request);
            yield* folder.saveAnswer(
              id,
              stringify({ model, system, prompt, reply }, { lineWidth: 0 }),
            );
            return reply;
          },
          Effect.catchTag("PlatformError", failure),
        ),
      });
    }),
  );

const decodeAnswer = (id: string, text: string) =>
  Effect.try({
    try: () => Schema.decodeUnknownSync(Answer)(parse(text)),
    catch: asMessage,
  }).pipe(Effect.catch((message) => failure(`invalid answers/${id}.yaml: ${message}`)));

const failure = (cause: unknown) =>
  Effect.fail(new ModelProviderError({ cause, retryable: false }));
