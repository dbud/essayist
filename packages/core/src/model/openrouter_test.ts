import { Duration, Effect, Fiber } from "effect";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { expect, test } from "vitest";

import { layerOpenRouter } from "./openrouter.ts";
import { ModelProvider } from "./provider.ts";

const REQUEST = { models: ["m/a", "m/b"], prompt: "Read it." };

const complete = (fetch: typeof globalThis.fetch) =>
  ModelProvider.use((provider) => provider.complete(REQUEST)).pipe(
    Effect.provide(layerOpenRouter("key")),
    Effect.provideService(FetchHttpClient.Fetch, fetch),
  );

const chatResult = (message: object, extra: object = {}) =>
  Response.json({
    id: "gen-1",
    object: "chat.completion",
    created: 1,
    model: "m/b",
    system_fingerprint: null,
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", ...message } }],
    ...extra,
  });

const errorReply = (status: number, message: string) =>
  Response.json({ error: { code: status, message } }, { status });

const failureOf = (fetch: typeof globalThis.fetch) =>
  Effect.runPromise(Effect.flip(complete(fetch)));

test("layerOpenRouter -- sends the models and the prompt, and reads the reply", async () => {
  const requests: Request[] = [];
  const reply = await Effect.runPromise(
    complete(async (input, init) => {
      requests.push(new Request(input, init));
      return chatResult(
        { content: "Done.", reasoning: "because" },
        {
          usage: {
            prompt_tokens: 30,
            completion_tokens: 20,
            total_tokens: 50,
            cost: 0.5,
            prompt_tokens_details: { cached_tokens: 10 },
            completion_tokens_details: { reasoning_tokens: 5 },
          },
        },
      );
    }),
  );

  expect(reply).toEqual({
    text: "Done.",
    model: "m/b",
    reasoning: "because",
    usage: { inputTokens: 30, outputTokens: 20, cachedTokens: 10, reasoningTokens: 5, cost: 0.5 },
  });
  expect(requests.length).toBe(1);
  expect(requests[0].headers.get("authorization")).toBe("Bearer key");
  expect(await requests[0].json()).toEqual({
    models: REQUEST.models,
    messages: [{ role: "user", content: REQUEST.prompt }],
  });
});

test("layerOpenRouter -- joins the text parts of a reply", async () => {
  const content = [
    { type: "text", text: "One. " },
    { type: "text", text: "Two." },
  ];
  const reply = await Effect.runPromise(complete(async () => chatResult({ content })));
  expect(reply).toEqual({ text: "One. Two.", model: "m/b" });
});

test("layerOpenRouter -- a reply without text is retryable", async () => {
  const error = await failureOf(async () => chatResult({ content: "" }));
  expect(error.retryable).toBe(true);
  expect(error.message).toContain("no message content");
});

test.each([
  [429, true],
  [500, true],
  [400, false],
  [401, false],
])("layerOpenRouter -- status %i has retryable %s", async (status, retryable) => {
  const error = await failureOf(async () => errorReply(status, "refused"));
  expect(error.retryable).toBe(retryable);
});

test("layerOpenRouter -- a failed connection is retryable", async () => {
  const error = await failureOf(() => Promise.reject(new TypeError("fetch failed")));
  expect(error.retryable).toBe(true);
});

test("layerOpenRouter -- a request times out after five minutes, and is retryable", async () => {
  const error = await Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        Effect.flip(complete(() => new Promise<Response>(() => {}))),
      );
      yield* TestClock.adjust(Duration.minutes(5));
      return yield* Fiber.join(fiber);
    }).pipe(Effect.provide(TestClock.layer())),
  );
  expect(error.retryable).toBe(true);
});
