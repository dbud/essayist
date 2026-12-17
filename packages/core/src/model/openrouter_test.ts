import { expect, it } from "@effect/vitest";
import { Duration, Effect, Fiber } from "effect";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";

import { layerOpenRouter } from "./openrouter.ts";
import { type ModelRequest, ModelProvider } from "./provider.ts";

const REQUEST = { models: ["m/a", "m/b"], system: "", prompt: "Read it." };

const complete = (fetch: typeof globalThis.fetch, request: ModelRequest = REQUEST) =>
  ModelProvider.use((provider) => provider.complete(request)).pipe(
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

const failureOf = (fetch: typeof globalThis.fetch) => Effect.flip(complete(fetch));

it.effect("layerOpenRouter -- sends the models and the prompt, and reads the reply", () =>
  Effect.gen(function* () {
    const requests: Request[] = [];
    const reply = yield* complete(async (input, init) => {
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
    });

    expect(reply).toEqual({
      text: "Done.",
      model: "m/b",
      reasoning: "because",
      usage: { inputTokens: 30, outputTokens: 20, cachedTokens: 10, reasoningTokens: 5, cost: 0.5 },
    });
    expect(requests.length).toBe(1);
    expect(requests[0].headers.get("authorization")).toBe("Bearer key");
    expect(yield* Effect.promise(() => requests[0].json())).toEqual({
      models: REQUEST.models,
      messages: [{ role: "user", content: REQUEST.prompt }],
    });
  }),
);

it.effect("layerOpenRouter -- sends the effort as the effort of the reasoning", () =>
  Effect.gen(function* () {
    const bodies: unknown[] = [];
    yield* complete(
      async (input, init) => {
        bodies.push(await new Request(input, init).json());
        return chatResult({ content: "Done." });
      },
      { ...REQUEST, effort: "low" },
    );
    expect(bodies).toEqual([
      {
        models: REQUEST.models,
        messages: [{ role: "user", content: REQUEST.prompt }],
        reasoning: { effort: "low" },
      },
    ]);
  }),
);

it.effect("layerOpenRouter -- joins the text parts of a reply", () =>
  Effect.gen(function* () {
    const content = [
      { type: "text", text: "One. " },
      { type: "text", text: "Two." },
    ];
    const reply = yield* complete(async () => chatResult({ content }));
    expect(reply).toEqual({ text: "One. Two.", model: "m/b" });
  }),
);

it.effect("layerOpenRouter -- sends the system part as a system message", () =>
  Effect.gen(function* () {
    const requests: Request[] = [];
    yield* complete(
      async (input, init) => {
        requests.push(new Request(input, init));
        return chatResult({ content: "Done." });
      },
      { ...REQUEST, system: "You are an editor." },
    );
    const body = yield* Effect.promise(() => requests[0].json());
    expect(body.messages).toEqual([
      { role: "system", content: "You are an editor." },
      { role: "user", content: REQUEST.prompt },
    ]);
  }),
);

it.effect("layerOpenRouter -- a reply without text is retryable", () =>
  Effect.gen(function* () {
    const error = yield* failureOf(async () => chatResult({ content: "" }));
    expect(error.retryable).toBe(true);
    expect(error.message).toContain("no message content");
  }),
);

it.effect.each([
  [429, true],
  [500, true],
  [400, false],
  [401, false],
] as const)("layerOpenRouter -- status %i has retryable %s", ([status, retryable]) =>
  Effect.gen(function* () {
    const error = yield* failureOf(async () => errorReply(status, "refused"));
    expect(error.retryable).toBe(retryable);
  }),
);

it.effect("layerOpenRouter -- a failed connection is retryable", () =>
  Effect.gen(function* () {
    const error = yield* failureOf(() => Promise.reject(new TypeError("fetch failed")));
    expect(error.retryable).toBe(true);
  }),
);

it.effect("layerOpenRouter -- a request times out after five minutes, and is retryable", () =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(failureOf(() => new Promise<Response>(() => {})));
    yield* TestClock.adjust(Duration.minutes(5));
    const error = yield* Fiber.join(fiber);
    expect(error.retryable).toBe(true);
  }),
);
