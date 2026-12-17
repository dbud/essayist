import { Context, type Effect, Schema } from "effect";

import { asMessage } from "#/errors.ts";

export const ModelCallUsage = Schema.Struct({
  inputTokens: Schema.Int,
  outputTokens: Schema.Int,
  cachedTokens: Schema.optionalKey(Schema.Int),
  reasoningTokens: Schema.optionalKey(Schema.Int),
  cost: Schema.optionalKey(Schema.Number),
});
export type ModelCallUsage = typeof ModelCallUsage.Type;

export interface Prompt {
  readonly system: string;
  readonly prompt: string;
}

export const Effort = Schema.Literals(["low", "medium", "high", "xhigh", "max"]);
export type Effort = typeof Effort.Type;

export interface ModelRequest extends Prompt {
  /** In order of preference. */
  readonly models: readonly string[];
  readonly effort?: Effort;
}

export interface ModelReply {
  readonly text: string;
  /** The model that answered. */
  readonly model: string;
  readonly reasoning?: string;
  readonly usage?: ModelCallUsage;
}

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
