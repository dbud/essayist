import { it } from "@effect/vitest";
import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { Duration, Effect, Fiber, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";

import { ModelProvider } from "./provider.ts";
import {
  ModelCallError,
  type ModelCallRecord,
  ModelClient,
  type InvalidReply,
  type RetryFailure,
  ROUND_RETRY_DELAY_MS,
  type StructuredCallOptions,
  StructuredParseError,
} from "./service.ts";
import { createFakeModel, type FakeRound, providerError } from "./testing.ts";

const HUNG_UP = providerError("socket hang up", { retryable: true });

function structured<T extends Schema.ConstraintDecoder<unknown>>(
  schema: T,
  options?: StructuredCallOptions,
) {
  return Effect.gen(function* () {
    const client = yield* ModelClient;
    return yield* client.callModelStructured(
      { system: "", prompt: "ping", models: ["m/a"] },
      schema,
      options,
    );
  });
}

/** Runs a retrying program, advancing the test clock by each step of `advance`. */
const runClock = <A, E>(
  program: Effect.Effect<A, E, ModelClient>,
  rounds: FakeRound[],
  advance: Duration.Input[],
): Effect.Effect<{ result: A; prompts: string[] }, E> =>
  Effect.gen(function* () {
    const { model, prompts } = createFakeModel(rounds);
    const fiber = yield* Effect.forkChild(Effect.provide(program, model));
    for (const step of advance) {
      yield* TestClock.adjust(step);
      yield* Effect.yieldNow;
    }
    return { result: yield* Fiber.join(fiber), prompts };
  });

it.effect("ModelClient.callModelStructured -- parses the first reply", () =>
  Effect.gen(function* () {
    const { model } = createFakeModel([
      {
        text: '{"ok":true}',
        reasoning: "because",
        usage: { inputTokens: 3, outputTokens: 2, cachedTokens: 1 },
      },
    ]);
    const reasoning: string[] = [];
    const modelCalls: ModelCallRecord[] = [];

    const result = yield* Effect.provide(
      structured(Schema.Struct({ ok: Schema.Boolean }), {
        onReasoning: (text) => Effect.sync(() => reasoning.push(text)),
        onModelCall: (call) => Effect.sync(() => modelCalls.push(call)),
      }),
      model,
    );

    assertEquals(result, { ok: true });
    assertEquals(reasoning, ["because"]);
    assertEquals(modelCalls.length, 1);
    assertEquals(modelCalls[0].usage, {
      inputTokens: 3,
      outputTokens: 2,
      cachedTokens: 1,
    });
  }),
);

it.effect("ModelClient.callModelStructured -- an invalid reply triggers the re-ask", () =>
  Effect.gen(function* () {
    const { model, prompts } = createFakeModel([
      { text: "not json at all" },
      { text: '{"ok":true}' },
    ]);
    const invalid: InvalidReply[] = [];
    const modelCalls: ModelCallRecord[] = [];

    const result = yield* Effect.provide(
      structured(Schema.Struct({ ok: Schema.Boolean }), {
        onInvalidReply: (reply) => Effect.sync(() => invalid.push(reply)),
        onModelCall: (call) => Effect.sync(() => modelCalls.push(call)),
      }),
      model,
    );

    assertEquals(prompts.length, 2);
    assertEquals(prompts[1].includes("not json at all"), true);
    assertEquals(result, { ok: true });
    assertEquals(invalid.length, 1);
    assertEquals(modelCalls.length, 2);
  }),
);

it.effect("ModelClient.callModelStructured -- sends the system part with both requests", () =>
  Effect.gen(function* () {
    const systems: string[] = [];
    const replies = ["not json", '{"ok":true}'];
    const provider = Layer.succeed(ModelProvider, {
      complete: ({ system }) => {
        systems.push(system);
        return Effect.succeed({ model: "m/a", text: replies[systems.length - 1] });
      },
    });
    const call = ModelClient.use((client) =>
      client.callModelStructured(
        { system: "You are an editor.", prompt: "ping", models: ["m/a"] },
        Schema.Struct({ ok: Schema.Boolean }),
      ),
    );

    yield* Effect.provide(call, Layer.provide(ModelClient.layer, provider));
    assertEquals(systems, ["You are an editor.", "You are an editor."]);
  }),
);

it.effect("ModelClient.callModelStructured -- sends the effort to the provider", () =>
  Effect.gen(function* () {
    const efforts: (string | undefined)[] = [];
    const provider = Layer.succeed(ModelProvider, {
      complete: ({ effort }) => {
        efforts.push(effort);
        return Effect.succeed({ model: "m/a", text: '{"ok":true}' });
      },
    });
    const call = ModelClient.use((client) =>
      client.callModelStructured(
        { system: "", prompt: "ping", models: ["m/a"], effort: "low" },
        Schema.Struct({ ok: Schema.Boolean }),
      ),
    );

    yield* Effect.provide(call, Layer.provide(ModelClient.layer, provider));
    assertEquals(efforts, ["low"]);
  }),
);

it.effect("ModelClient.callModelStructured -- reports the events of both requests in order", () =>
  Effect.gen(function* () {
    const { model, prompts } = createFakeModel([
      { text: "wrong once", reasoning: "first" },
      { text: "wrong twice", reasoning: "second" },
    ]);
    const events: string[] = [];
    const record = (event: string) => Effect.sync(() => events.push(event));

    yield* Effect.provide(
      Effect.result(
        structured(Schema.Struct({ ok: Schema.Boolean }), {
          onPrompt: ({ prompt }) =>
            record(`prompt ${prompts.length} ${prompt.includes("wrong once")}`),
          onModelCall: () => record("model call"),
          onReasoning: (text) => record(`reasoning ${text}`),
          onInvalidReply: ({ raw }) => record(`invalid ${raw}`),
        }),
      ),
      model,
    );

    assertEquals(events, [
      "prompt 0 false",
      "model call",
      "reasoning first",
      "invalid wrong once",
      "prompt 1 true",
      "model call",
      "reasoning second",
      "invalid wrong twice",
    ]);
  }),
);

it.effect("ModelClient.callModelStructured -- a second parse failure fails typed", () =>
  Effect.gen(function* () {
    const { model } = createFakeModel([{ text: "wrong once" }, { text: "wrong twice" }]);

    const error = yield* Effect.flip(structured(Schema.Struct({ ok: Schema.Boolean }))).pipe(
      Effect.provide(model),
    );

    assertInstanceOf(error, StructuredParseError);
  }),
);

it.effect(
  "ModelClient.callModelStructured -- a transient failure is re-issued one second later",
  () =>
    Effect.gen(function* () {
      const { result, prompts } = yield* runClock(
        structured(Schema.Struct({ ok: Schema.Boolean })),
        [
          HUNG_UP,
          {
            text: '{"ok":true}',
          },
        ],
        [ROUND_RETRY_DELAY_MS],
      );

      assertEquals(prompts.length, 2);
      // The retry is the same prompt, not a correction.
      assertEquals(prompts[0], prompts[1]);
      assertEquals(result, { ok: true });
    }),
);

it.effect("ModelClient.callModelStructured -- a transient failure reports the retry", () =>
  Effect.gen(function* () {
    const retries: RetryFailure[] = [];

    yield* runClock(
      structured(Schema.Struct({ ok: Schema.Boolean }), {
        onRetry: (failure) => Effect.sync(() => retries.push(failure)),
      }),
      [
        HUNG_UP,
        {
          text: '{"ok":true}',
        },
      ],
      [ROUND_RETRY_DELAY_MS],
    );

    assertEquals(retries.length, 1);
    assertEquals(retries[0].attempt, 1);
    assert(retries[0].error.includes("socket hang up"), "the error report");
  }),
);

it.effect(
  "ModelClient.callModelStructured -- a transient failure gives up after three attempts, spaced linearly",
  () =>
    Effect.gen(function* () {
      const { model, prompts } = createFakeModel([HUNG_UP]);

      const fiber = yield* Effect.forkChild(
        Effect.flip(structured(Schema.Struct({ ok: Schema.Boolean }))).pipe(Effect.provide(model)),
      );
      yield* Effect.yieldNow;
      // The first attempt has dispatched and failed; the retry sleeps one full second.
      assertEquals(prompts.length, 1);
      yield* TestClock.adjust(Duration.millis(ROUND_RETRY_DELAY_MS - 1));
      yield* Effect.yieldNow;
      assertEquals(prompts.length, 1);
      // One more millisecond fires the second attempt, which sleeps two seconds.
      yield* TestClock.adjust(Duration.millis(1));
      yield* Effect.yieldNow;
      assertEquals(prompts.length, 2);
      yield* TestClock.adjust(Duration.millis(2 * ROUND_RETRY_DELAY_MS - 1));
      yield* Effect.yieldNow;
      assertEquals(prompts.length, 2);
      yield* TestClock.adjust(Duration.millis(1));
      yield* Effect.yieldNow;
      // The third attempt fails and the retries are exhausted.
      assertEquals(prompts.length, 3);

      assertInstanceOf(yield* Fiber.join(fiber), ModelCallError);
    }),
);

it.effect("ModelClient.callModelStructured -- a deterministic failure is not retried", () =>
  Effect.gen(function* () {
    const { model, prompts } = createFakeModel([
      providerError("invalid key", { retryable: false }),
    ]);

    yield* Effect.flip(structured(Schema.Struct({ ok: Schema.Boolean }))).pipe(
      Effect.provide(model),
    );

    assertEquals(prompts.length, 1);
  }),
);

it.effect("ModelClient.callModelStructured -- a re-ask that fails transiently is retried", () =>
  Effect.gen(function* () {
    const invalid: InvalidReply[] = [];
    const { result, prompts } = yield* runClock(
      structured(Schema.Struct({ ok: Schema.Boolean }), {
        onInvalidReply: (reply) => Effect.sync(() => invalid.push(reply)),
      }),
      [{ text: "not json at all" }, HUNG_UP, { text: '{"ok":true}' }],
      [ROUND_RETRY_DELAY_MS],
    );

    // One prompt for a correction, then two attempts at the same re-ask.
    assertEquals(prompts.length, 3);
    assertEquals(prompts[1], prompts[2]);
    assertEquals(prompts[1].includes("not json at all"), true);
    assertEquals(result, { ok: true });
    assertEquals(invalid.length, 1);
  }),
);
