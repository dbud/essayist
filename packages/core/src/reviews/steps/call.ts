import { Effect, Result, Schema } from "effect";

import { artifactType } from "#/flow/artifact.ts";
import { skip, step } from "#/flow/step.ts";
import { fromJsonSchema } from "#/json_schema.ts";
import { Effort, type ModelRequest, type Prompt } from "#/model/provider.ts";
import { ModelCallRecord, ModelClient } from "#/model/service.ts";
import { Bindings, type Lookup, resolveBindings } from "#/reviews/pass/bindings.ts";
import { joinBlocks } from "#/text/markdown.ts";
import { renderTemplate, TemplateError } from "#/text/template.ts";

/** `callStructured` delivers them in order. */
export const CallEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("prompt"), system: Schema.String, prompt: Schema.String }),
  Schema.Struct({ type: Schema.Literal("reasoning"), text: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("invalid_reply"),
    raw: Schema.String,
    error: Schema.String,
  }),
  Schema.Struct({ type: Schema.Literal("retry"), attempt: Schema.Int, error: Schema.String }),
  Schema.Struct({ type: Schema.Literal("model_call"), call: ModelCallRecord }),
]);
export type CallEvent = typeof CallEvent.Type;

/** Config of the `call` and `repair` nodes. */
export const CallConfig = Schema.Struct({
  system: Schema.String,
  /** Unrendered templates, a block each. */
  prompt: Schema.Array(Schema.String),
  models: Schema.NonEmptyArray(Schema.NonEmptyString),
  effort: Schema.optionalKey(Effort),
  /** Artifact type of the output. */
  writes: Schema.String,
  /** JSON Schema of the output. */
  schema: Schema.JsonObject,
  /** Bindings of the template names. A local without items skips the call. */
  bindings: Bindings,
});
export type CallConfig = typeof CallConfig.Type;

export interface CallStructuredOptions<T extends Schema.Codec<unknown, Schema.Json>> {
  onEvent: (event: CallEvent) => Effect.Effect<void>;
  request: ModelRequest;
  schema: T;
}

/** Calls the model for a structured output. The events go to `onEvent` as they happen. */
export const callStructured = Effect.fn("callStructured")(function* <
  T extends Schema.Codec<unknown, Schema.Json>,
>(options: CallStructuredOptions<T>) {
  const client = yield* ModelClient;
  return yield* client.callModelStructured(options.request, options.schema, {
    onPrompt: (prompt) => options.onEvent({ type: "prompt", ...prompt }),
    onModelCall: (call) => options.onEvent({ type: "model_call", call }),
    onReasoning: (text) => options.onEvent({ type: "reasoning", text }),
    onInvalidReply: (reply) => options.onEvent({ type: "invalid_reply", ...reply }),
    onRetry: (failure) => options.onEvent({ type: "retry", ...failure }),
  });
});

export class PromptRenderError extends Schema.TaggedError<PromptRenderError>()(
  "PromptRenderError",
  { errors: Schema.Array(TemplateError) },
) {
  override get message() {
    return this.errors.map((error) => error.message).join("; ");
  }
}

/**
 * Renders `system` and the blocks of `prompt`, calls the model, and writes the output as `writes`.
 */
export const callStep = step<CallEvent>()({
  config: CallConfig,
  run: Effect.fn("callStep")(function* (config, { inputs, artifact, emit }) {
    const lookup = resolveBindings(config.bindings, inputs);
    if (Result.isFailure(lookup)) return skip(`nothing for ${lookup.failure}`);
    const schema = yield* Effect.fromResult(fromJsonSchema(config.schema));
    const input = yield* Effect.fromResult(renderPrompt(config, lookup.success));
    const output = yield* callStructured({
      onEvent: emit,
      request: {
        ...input,
        models: config.models,
        ...(config.effort !== undefined ? { effort: config.effort } : {}),
      },
      schema,
    });
    return [yield* artifact(artifactType(config.writes, schema), output)];
  }),
});

function renderPrompt(
  { system, prompt }: CallConfig,
  lookup: Lookup,
): Result.Result<Prompt, PromptRenderError> {
  return Result.all({
    system: renderTemplate(system, lookup),
    prompt: renderTemplate(joinBlocks(...prompt), lookup),
  }).pipe(Result.mapError((errors) => new PromptRenderError({ errors })));
}
