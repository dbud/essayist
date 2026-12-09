import { assert, assertEquals } from "@std/assert";
import { Duration, Effect, Fiber, type Layer, Result, Schema } from "effect";
import { TestClock } from "effect/testing";
import { test } from "vitest";

import {
  ModelCallError,
  type ModelCallRecord,
  ModelClient,
  type RepairAttempt,
  type RetryFailure,
  ROUND_RETRY_DELAY_MS,
  type StructuredCallOptions,
  StructuredParseError,
} from "./service.ts";
import { createFakeModel, type FakeRound, providerError } from "./testing.ts";

const HUNG_UP = providerError("socket hang up", { retryable: true });

const provideWith = <A, E>(
  program: Effect.Effect<A, E, ModelClient>,
  model: Layer.Layer<ModelClient>,
): Effect.Effect<A, E> => Effect.provide(program, model);

function structured<T extends Schema.ConstraintDecoder<unknown>>(
  schema: T,
  options?: StructuredCallOptions,
) {
  return Effect.gen(function* () {
    const client = yield* ModelClient;
    return yield* client.callModelStructured("ping", schema, ["m/a"], options);
  });
}

/** Runs a retrying program on the test clock, advancing it by each step of `advance`. */
const runClock = <A, E>(
  program: Effect.Effect<A, E, ModelClient>,
  rounds: FakeRound[],
  advance: Duration.Input[],
): Effect.Effect<{ result: A; prompts: string[] }, E> =>
  Effect.gen(function* () {
    const { model, prompts } = createFakeModel(rounds);
    const fiber = yield* Effect.forkChild(provideWith(program, model));
    for (const step of advance) {
      yield* TestClock.adjust(step);
      yield* Effect.yieldNow;
    }
    return { result: yield* Fiber.join(fiber), prompts };
  }).pipe(Effect.provide(TestClock.layer()));

test("ModelClient.callModelStructured -- parses the first reply", async () => {
  const { model } = createFakeModel([
    {
      text: '{"ok":true}',
      reasoning: "because",
      usage: { inputTokens: 3, outputTokens: 2, cachedTokens: 1 },
    },
  ]);
  const reasoning: string[] = [];
  const modelCalls: ModelCallRecord[] = [];

  const result = await Effect.runPromise(
    provideWith(
      structured(Schema.Struct({ ok: Schema.Boolean }), {
        onReasoning: (text) => Effect.sync(() => reasoning.push(text)),
        onModelCall: (call) => Effect.sync(() => modelCalls.push(call)),
      }),
      model,
    ),
  );

  assertEquals(result, { ok: true });
  assertEquals(reasoning, ["because"]);
  assertEquals(modelCalls.length, 1);
  assertEquals(modelCalls[0].usage, {
    inputTokens: 3,
    outputTokens: 2,
    cachedTokens: 1,
  });
});

test("ModelClient.callModelStructured -- an invalid reply triggers the re-ask", async () => {
  const { model, prompts } = createFakeModel([
    { text: "not json at all" },
    { text: '{"ok":true}' },
  ]);
  const repairs: RepairAttempt[] = [];
  const modelCalls: ModelCallRecord[] = [];

  const result = await Effect.runPromise(
    provideWith(
      structured(Schema.Struct({ ok: Schema.Boolean }), {
        onRepair: (repair) => Effect.sync(() => repairs.push(repair)),
        onModelCall: (call) => Effect.sync(() => modelCalls.push(call)),
      }),
      model,
    ),
  );

  assertEquals(prompts.length, 2);
  assertEquals(prompts[1].includes("not json at all"), true);
  assertEquals(result, { ok: true });
  assertEquals(repairs.length, 1);
  assertEquals(modelCalls.length, 2);
});

test("ModelClient.callModelStructured -- reports the events of both requests in order", async () => {
  const { model, prompts } = createFakeModel([
    { text: "wrong once", reasoning: "first" },
    { text: "wrong twice", reasoning: "second" },
  ]);
  const events: string[] = [];
  const record = (event: string) => Effect.sync(() => events.push(event));

  await Effect.runPromise(
    provideWith(
      Effect.result(
        structured(Schema.Struct({ ok: Schema.Boolean }), {
          onPrompt: (text) => record(`prompt ${prompts.length} ${text.includes("wrong once")}`),
          onModelCall: () => record("model call"),
          onReasoning: (text) => record(`reasoning ${text}`),
          onRepair: ({ raw }) => record(`repair ${raw}`),
        }),
      ),
      model,
    ),
  );

  assertEquals(events, [
    "prompt 0 false",
    "model call",
    "reasoning first",
    "repair wrong once",
    "prompt 1 true",
    "model call",
    "reasoning second",
    "repair wrong twice",
  ]);
});

test("ModelClient.callModelStructured -- a second parse failure fails typed", async () => {
  const { model } = createFakeModel([{ text: "wrong once" }, { text: "wrong twice" }]);

  const outcome = await Effect.runPromise(
    provideWith(Effect.result(structured(Schema.Struct({ ok: Schema.Boolean }))), model),
  );

  assert(Result.isFailure(outcome), "the double parse failure must fail");
  if (Result.isFailure(outcome)) {
    assert(outcome.failure instanceof StructuredParseError, "the parse failure type");
  }
});

test("ModelClient.callModelStructured -- a transient failure is re-issued one second later", async () => {
  const { result, prompts } = await Effect.runPromise(
    runClock(
      structured(Schema.Struct({ ok: Schema.Boolean })),
      [
        HUNG_UP,
        {
          text: '{"ok":true}',
        },
      ],
      [ROUND_RETRY_DELAY_MS],
    ),
  );

  assertEquals(prompts.length, 2);
  // The retry is the same prompt, not a repair.
  assertEquals(prompts[0], prompts[1]);
  assertEquals(result, { ok: true });
});

test("ModelClient.callModelStructured -- a transient failure reports the retry", async () => {
  const retries: RetryFailure[] = [];

  await Effect.runPromise(
    runClock(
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
    ),
  );

  assertEquals(retries.length, 1);
  assertEquals(retries[0].attempt, 1);
  assert(retries[0].error.includes("socket hang up"), "the error report");
});

test("ModelClient.callModelStructured -- a transient failure gives up after three attempts, spaced linearly", async () => {
  const { model, prompts } = createFakeModel([HUNG_UP]);

  const outcome = await Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        provideWith(Effect.result(structured(Schema.Struct({ ok: Schema.Boolean }))), model),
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
      return yield* Fiber.join(fiber);
    }).pipe(Effect.provide(TestClock.layer())),
  );

  assert(Result.isFailure(outcome), "exhausted retries must fail");
  if (Result.isFailure(outcome)) {
    assert(outcome.failure instanceof ModelCallError, "the model error type");
  }
});

test("ModelClient.callModelStructured -- a deterministic failure is not retried", async () => {
  const { model, prompts } = createFakeModel([providerError("invalid key", { retryable: false })]);

  await Effect.runPromise(
    provideWith(Effect.result(structured(Schema.Struct({ ok: Schema.Boolean }))), model),
  );

  assertEquals(prompts.length, 1);
});

test("ModelClient.callModelStructured -- a re-ask that fails transiently is retried", async () => {
  const repairs: RepairAttempt[] = [];
  const { result, prompts } = await Effect.runPromise(
    runClock(
      structured(Schema.Struct({ ok: Schema.Boolean }), {
        onRepair: (repair) => Effect.sync(() => repairs.push(repair)),
      }),
      [{ text: "not json at all" }, HUNG_UP, { text: '{"ok":true}' }],
      [ROUND_RETRY_DELAY_MS],
    ),
  );

  // One repair prompt, then two attempts at the same re-ask.
  assertEquals(prompts.length, 3);
  assertEquals(prompts[1], prompts[2]);
  assertEquals(prompts[1].includes("not json at all"), true);
  assertEquals(result, { ok: true });
  assertEquals(repairs.length, 1);
});
