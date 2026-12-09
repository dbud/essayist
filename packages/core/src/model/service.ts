/** Structured calls to a model provider, with schema validation, a repair round and retries. */

import { Clock, Context, Effect, Layer, Result, Schema } from "effect";

import { asMessage } from "#/errors.ts";
import { joinBlocks } from "#/text/markdown.ts";

import { generateInstructions, stripMarkdownFences } from "./instructions.ts";
import { ModelCallUsage, ModelProvider, type ModelProviderError } from "./provider.ts";

/** A settled model call, for the trace. */
export const ModelCallRecord = Schema.Struct({
  /** The model that answered. */
  model: Schema.String,
  durationMs: Schema.Number,
  usage: Schema.optionalKey(ModelCallUsage),
});
export type ModelCallRecord = Schema.Schema.Type<typeof ModelCallRecord>;

/** A reply rejected by the schema. */
export interface RepairAttempt {
  raw: string;
  /** Validation error, included in the repair prompt. */
  error: string;
}

export interface RetryFailure {
  /** Counted from 1. */
  attempt: number;
  error: string;
}

/** Callbacks for the events of a structured call, run as the events happen. */
export interface StructuredCallOptions {
  onPrompt?: (text: string) => Effect.Effect<void>;
  onModelCall?: (call: ModelCallRecord) => Effect.Effect<void>;
  onReasoning?: (text: string) => Effect.Effect<void>;
  onRepair?: (repair: RepairAttempt) => Effect.Effect<void>;
  onRetry?: (failure: RetryFailure) => Effect.Effect<void>;
}

/** The reply and its repair both failed the schema. */
export class StructuredParseError extends Schema.TaggedError<StructuredParseError>()(
  "StructuredParseError",
  { raw: Schema.String, detail: Schema.String },
) {
  override get message() {
    return this.detail;
  }
}

/** The provider failed with an error that is not retryable, or on every attempt. */
export class ModelCallError extends Schema.TaggedError<ModelCallError>()("ModelCallError", {
  cause: Schema.Defect(),
}) {
  override get message() {
    return "the model call failed";
  }
}

export interface Interface {
  /**
   * Asks for JSON matching `schema` and returns it decoded. An invalid reply is sent back once for
   * repair; a second invalid reply fails with {@linkcode StructuredParseError}.
   */
  callModelStructured<T extends Schema.ConstraintDecoder<unknown>>(
    input: string,
    schema: T,
    models: readonly string[],
    options?: StructuredCallOptions,
  ): Effect.Effect<T["Type"], StructuredParseError | ModelCallError>;
}

export class ModelClient extends Context.Service<ModelClient, Interface>()(
  "@essayist/core/model/ModelClient",
) {
  static readonly layer: Layer.Layer<ModelClient, never, ModelProvider> = Layer.effect(
    ModelClient,
    Effect.map(ModelProvider, (provider) => buildImpl(provider)),
  );
}

const MAX_ROUND_ATTEMPTS = 3;

export const ROUND_RETRY_DELAY_MS = 1_000;

interface Settled {
  text: string;
  reasoning: string | undefined;
  call: ModelCallRecord;
}

function buildImpl(provider: typeof ModelProvider.Service) {
  const callModelStructured = <T extends Schema.ConstraintDecoder<unknown>>(
    input: string,
    schema: T,
    models: readonly string[],
    options?: StructuredCallOptions,
  ): Effect.Effect<T["Type"], StructuredParseError | ModelCallError> =>
    Effect.gen(function* () {
      const prompt = `${input}\n\n${generateInstructions(schema)}`;

      const post = (requestText: string): Effect.Effect<Settled, ModelProviderError> =>
        Effect.gen(function* () {
          const startedAt = yield* Clock.currentTimeMillis;
          const { text, reasoning, model, usage } = yield* provider.complete({
            models,
            prompt: requestText,
          });
          const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
          return {
            text,
            reasoning,
            call: { model, durationMs, ...(usage !== undefined ? { usage } : {}) },
          };
        });

      /** Retries while the error is retryable, waiting longer after each attempt. */
      const attempted = (requestText: string): Effect.Effect<Settled, ModelCallError> =>
        Effect.gen(function* () {
          for (let attempt = 1; ; attempt++) {
            yield* Effect.logInfo("structured call dispatched", {
              attempt,
              models,
            });
            const outcome = yield* Effect.result(post(requestText));
            if (Result.isSuccess(outcome)) {
              yield* Effect.logInfo("structured call settled", { models });
              return outcome.success;
            }
            if (!outcome.failure.retryable || attempt >= MAX_ROUND_ATTEMPTS) {
              return yield* Effect.fail(new ModelCallError({ cause: outcome.failure }));
            }
            const error = asMessage(outcome.failure);
            if (options?.onRetry) {
              yield* options.onRetry({ attempt, error });
            }
            yield* Effect.logWarning("structured call failed transiently, retrying", {
              attempt,
              error,
            });
            yield* Effect.sleep(attempt * ROUND_RETRY_DELAY_MS);
          }
        });

      if (options?.onPrompt) yield* options.onPrompt(prompt);
      const first = yield* attempted(prompt);
      if (options?.onModelCall) yield* options.onModelCall(first.call);
      if (first.reasoning !== undefined && options?.onReasoning) {
        yield* options.onReasoning(first.reasoning);
      }

      const firstParse = parseStructured(first.text, schema);
      if (Result.isSuccess(firstParse)) return firstParse.success;

      const message = asMessage(firstParse.failure);
      const repair: RepairAttempt = { raw: first.text, error: message };
      if (options?.onRepair) yield* options.onRepair(repair);
      const repairPrompt = repairInput(prompt, first.text, message);
      if (options?.onPrompt) yield* options.onPrompt(repairPrompt);
      const retry = yield* attempted(repairPrompt);
      if (options?.onModelCall) yield* options.onModelCall(retry.call);
      if (retry.reasoning !== undefined && options?.onReasoning) {
        yield* options.onReasoning(retry.reasoning);
      }

      const retryParse = parseStructured(retry.text, schema);
      if (Result.isFailure(retryParse)) {
        const retryMessage = asMessage(retryParse.failure);
        if (options?.onRepair) {
          yield* options.onRepair({ raw: retry.text, error: retryMessage });
        }
        return yield* Effect.fail(
          new StructuredParseError({ raw: retry.text, detail: retryMessage }),
        );
      }
      return retryParse.success;
    });

  return ModelClient.of({ callModelStructured });
}

function parseStructured<T extends Schema.ConstraintDecoder<unknown>>(
  text: string,
  schema: T,
): Result.Result<T["Type"], Error> {
  let json: unknown;
  try {
    json = JSON.parse(stripMarkdownFences(text));
  } catch (cause) {
    return Result.fail(cause instanceof Error ? cause : new Error(String(cause)));
  }
  return Schema.decodeUnknownResult(schema)(json);
}

function repairInput(prompt: string, raw: string, error: string): string {
  return joinBlocks([
    prompt,
    "Your previous reply was not valid for the schema.",
    "Raw reply:",
    raw,
    `Validation error: ${error}`,
    "Return only one corrected JSON object matching the schema, with no extra text.",
  ]);
}
