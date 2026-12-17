/** Structured calls to a model provider, with schema validation, a correction of an invalid reply,
 * and retries. */

import { Clock, Context, Effect, ErrorReporter, Layer, Result, Schema } from "effect";

import { asMessage } from "#/errors.ts";
import { joinBlocks } from "#/text/markdown.ts";

import { generateInstructions, stripMarkdownFences } from "./instructions.ts";
import { ModelCallUsage, ModelProvider, type ModelRequest, type Prompt } from "./provider.ts";

/** A model call that got a reply, for the trace. */
export const ModelCallRecord = Schema.Struct({
  /** The model that answered. */
  model: Schema.String,
  durationMs: Schema.Number,
  usage: Schema.optionalKey(ModelCallUsage),
});
export type ModelCallRecord = Schema.Schema.Type<typeof ModelCallRecord>;

/** A reply that is not valid JSON for the schema. */
export interface InvalidReply {
  raw: string;
  /** Validation error, included in the prompt for a correction. */
  error: string;
}

export interface RetryFailure {
  /** Counted from 1. */
  attempt: number;
  error: string;
}

/** Callbacks for the events of a structured call, run as the events happen. */
export interface StructuredCallOptions {
  onPrompt?: (prompt: Prompt) => Effect.Effect<void>;
  onModelCall?: (call: ModelCallRecord) => Effect.Effect<void>;
  onReasoning?: (text: string) => Effect.Effect<void>;
  onInvalidReply?: (reply: InvalidReply) => Effect.Effect<void>;
  onRetry?: (failure: RetryFailure) => Effect.Effect<void>;
}

/**
 * Neither the reply nor its correction was valid JSON for the schema. The replies are in the events
 * of the call, and not in the error, since they can quote the essay.
 */
export class StructuredParseError extends Schema.TaggedError<StructuredParseError>()(
  "StructuredParseError",
  {},
) {
  override readonly [ErrorReporter.severity] = "Warn";

  override get message() {
    return "the model gave no valid reply, even when asked to correct it";
  }
}

/** The provider failed with an error that is not retryable, or on every attempt. */
export class ModelCallError extends Schema.TaggedError<ModelCallError>()("ModelCallError", {
  cause: Schema.Defect(),
}) {
  override get message() {
    return `the model call failed: ${asMessage(this.cause)}`;
  }
}

export interface Interface {
  /**
   * Asks for JSON matching `schema` and returns it decoded. An invalid reply is sent back once
   * for correction; a second invalid reply fails with {@linkcode StructuredParseError}. Retryable
   * errors of the provider are retried before failing with {@linkcode ModelCallError}.
   */
  callModelStructured<T extends Schema.ConstraintDecoder<unknown>>(
    request: ModelRequest,
    schema: T,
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

function buildImpl(provider: typeof ModelProvider.Service) {
  const callModelStructured = Effect.fn("ModelClient.callModelStructured")(function* <
    T extends Schema.ConstraintDecoder<unknown>,
  >(request: ModelRequest, schema: T, options?: StructuredCallOptions) {
    const { models, effort } = request;
    const formatted: Prompt = {
      system: request.system,
      prompt: `${request.prompt}\n\n${generateInstructions(schema)}`,
    };

    const post = Effect.fn("post")(function* (message: Prompt) {
      const startedAt = yield* Clock.currentTimeMillis;
      const { text, reasoning, model, usage } = yield* provider.complete({
        ...request,
        ...message,
      });
      const durationMs = (yield* Clock.currentTimeMillis) - startedAt;
      const call: ModelCallRecord = {
        model,
        durationMs,
        ...(usage !== undefined ? { usage } : {}),
      };
      return { text, reasoning, call };
    });

    /** Posts a prompt. Retryable errors are retried, waiting longer after each attempt. */
    const attempted = Effect.fn("attempted")(function* (message: Prompt) {
      for (let attempt = 1; ; attempt++) {
        yield* Effect.logInfo("structured call dispatched", { attempt, models, effort });
        const outcome = yield* Effect.result(post(message));
        if (Result.isSuccess(outcome)) {
          yield* Effect.logInfo("structured call settled", { models, effort });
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

    /** Sends a prompt and parses the reply, reporting each event. */
    const ask = Effect.fn("ask")(function* (message: Prompt) {
      if (options?.onPrompt) yield* options.onPrompt(message);
      const { text, reasoning, call } = yield* attempted(message);
      if (options?.onModelCall) yield* options.onModelCall(call);
      if (reasoning !== undefined && options?.onReasoning) {
        yield* options.onReasoning(reasoning);
      }
      const parsed = Result.mapError(parseStructured(text, schema), (error): InvalidReply => ({
        raw: text,
        error: asMessage(error),
      }));
      if (Result.isFailure(parsed) && options?.onInvalidReply) {
        yield* options.onInvalidReply(parsed.failure);
      }
      return parsed;
    });

    const first = yield* ask(formatted);
    if (Result.isSuccess(first)) return first.success;
    const corrected = yield* ask({
      ...formatted,
      prompt: correctionPrompt(formatted.prompt, first.failure),
    });
    if (Result.isSuccess(corrected)) return corrected.success;
    return yield* new StructuredParseError();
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

function correctionPrompt(prompt: string, { raw, error }: InvalidReply): string {
  return joinBlocks([
    prompt,
    "Your previous reply was not valid for the schema.",
    "Raw reply:",
    raw,
    `Validation error: ${error}`,
    "Return only one corrected JSON object matching the schema, with no extra text.",
  ]);
}
