import { Context, type Effect, Schema } from "effect";

import { asMessage } from "#/errors.ts";

export const ModelCallUsage = Schema.Struct({
  inputTokens: Schema.Int,
  outputTokens: Schema.Int,
  cachedTokens: Schema.optional(Schema.Int),
  reasoningTokens: Schema.optional(Schema.Int),
  cost: Schema.optional(Schema.Number),
});
export type ModelCallUsage = typeof ModelCallUsage.Type;

export const Prompt = Schema.Struct({
  system: Schema.String,
  prompt: Schema.String,
});
export type Prompt = typeof Prompt.Type;

export const Effort = Schema.Literals(["low", "medium", "high", "xhigh", "max"]);
export type Effort = typeof Effort.Type;

export const ModelRequest = Schema.Struct({
  ...Prompt.fields,
  /** In order of preference. */
  models: Schema.Array(Schema.String),
  effort: Schema.optional(Effort),
});
export type ModelRequest = typeof ModelRequest.Type;

export const ModelReply = Schema.Struct({
  text: Schema.String,
  /** The model that answered. */
  model: Schema.String,
  reasoning: Schema.optional(Schema.String),
  usage: Schema.optional(ModelCallUsage),
});
export type ModelReply = typeof ModelReply.Type;

export class ModelProviderError extends Schema.TaggedError<ModelProviderError>()(
  "ModelProviderError",
  {
    cause: Schema.Defect(),
    /** True when the same request may succeed later. */
    retryable: Schema.Boolean,
  },
) {
  override get message() {
    return asMessage(this.cause);
  }
}

export interface Interface {
  /** Sends a single request, without retries. */
  complete(request: ModelRequest): Effect.Effect<ModelReply, ModelProviderError>;
}

/** Source of model replies, such as OpenRouter. */
export class ModelProvider extends Context.Service<ModelProvider, Interface>()(
  "@essayist/core/model/ModelProvider",
) {}
