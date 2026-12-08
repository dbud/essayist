import { Effect, Schema } from "effect";

import {
  type ModelCallError,
  ModelCallRecord,
  ModelClient,
  type StructuredParseError,
} from "#/model/service.ts";

/** `callStructured` delivers them in order and ends with `output`. */
export const CallEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("prompt"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("reasoning"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("repair"), raw: Schema.String, error: Schema.String }),
  Schema.Struct({ type: Schema.Literal("retry"), attempt: Schema.Int, error: Schema.String }),
  Schema.Struct({ type: Schema.Literal("output"), output: Schema.Json }),
  Schema.Struct({ type: Schema.Literal("model_call"), call: ModelCallRecord }),
]);
export type CallEvent = typeof CallEvent.Type;

/** Config of the `call` and `repair` nodes. */
export const CallConfig = Schema.Struct({
  system: Schema.String,
  /** Unrendered templates, a block each. */
  prompt: Schema.Array(Schema.String),
  models: Schema.NonEmptyArray(Schema.NonEmptyString),
  /** Artifact type of the output. */
  writes: Schema.String,
  /** JSON Schema of the output. */
  schema: Schema.JsonObject,
  /** Values for the template names beyond the inputs. */
  constants: Schema.JsonObject,
});
export type CallConfig = typeof CallConfig.Type;

export interface CallStructuredOptions<T extends Schema.Codec<unknown, Schema.Json>> {
  onEvent: (event: CallEvent) => Effect.Effect<void>;
  input: string;
  models: readonly string[];
  schema: T;
  includeExample?: boolean;
}

/** Call the model for a structured output, delivering the events to
 * onEvent as they happen and ending with the output event. */
export function callStructured<T extends Schema.Codec<unknown, Schema.Json>>(
  options: CallStructuredOptions<T>,
): Effect.Effect<T["Type"], StructuredParseError | ModelCallError, ModelClient> {
  return Effect.gen(function* () {
    const client = yield* ModelClient;
    const output = yield* client.callModelStructured(
      options.input,
      options.schema,
      options.models,
      {
        includeExample: options.includeExample,
        onPrompt: (text) => options.onEvent({ type: "prompt", text }),
        onModelCall: (call) => options.onEvent({ type: "model_call", call }),
        onReasoning: (text) => options.onEvent({ type: "reasoning", text }),
        onRepair: (repair) => options.onEvent({ type: "repair", ...repair }),
        onRetry: (failure) => options.onEvent({ type: "retry", ...failure }),
      },
    );
    // The trace stores the encoded output. Encoding a value that was just decoded can't fail.
    const encoded = yield* Effect.orDie(Schema.encodeEffect(options.schema)(output));
    yield* options.onEvent({ type: "output", output: encoded });
    return output;
  });
}
