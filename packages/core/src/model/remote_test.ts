import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { FetchHttpClient, HttpEffect } from "effect/http";

import {
  ModelProvider,
  ModelProviderError,
  type ModelReply,
  type ModelRequest,
} from "./provider.ts";
import { layerRemoteProvider, serveRemoteProvider } from "./remote.ts";

const SERVER_URL = "http://bridge.test/model";
const REQUEST: ModelRequest = {
  models: ["opus"],
  effort: "high",
  system: "Be kind.",
  prompt: "Read it.",
};

/** Sends `request` through `layerRemoteProvider` to a server running `complete`. */
const completeRemotely = (
  complete: (request: ModelRequest) => Effect.Effect<ModelReply, ModelProviderError>,
  request: ModelRequest = REQUEST,
) =>
  Effect.gen(function* () {
    const handler = HttpEffect.toWebHandler(
      yield* serveRemoteProvider.pipe(Effect.provideService(ModelProvider, { complete })),
    );
    return yield* ModelProvider.use((provider) => provider.complete(request)).pipe(
      Effect.provide(layerRemoteProvider(SERVER_URL)),
      Effect.provideService(FetchHttpClient.Fetch, (input, init) =>
        handler(new Request(input, init)),
      ),
    );
  });

it.effect("layerRemoteProvider -- sends the request and returns the reply of the server", () =>
  Effect.gen(function* () {
    const received: ModelRequest[] = [];
    const reply = yield* completeRemotely((request) => {
      received.push(request);
      return Effect.succeed({
        text: "Done.",
        model: "claude-opus",
        usage: { inputTokens: 30, outputTokens: 20, cachedTokens: 10 },
      });
    });

    expect(received).toEqual([REQUEST]);
    expect(reply).toEqual({
      text: "Done.",
      model: "claude-opus",
      usage: { inputTokens: 30, outputTokens: 20, cachedTokens: 10 },
    });
  }),
);

it.effect("layerRemoteProvider -- returns the error of the server with its retry flag", () =>
  Effect.gen(function* () {
    for (const retryable of [true, false]) {
      const error = yield* Effect.flip(
        completeRemotely(() =>
          Effect.fail(new ModelProviderError({ cause: "limit reached", retryable })),
        ),
      );
      expect(error).toBeInstanceOf(ModelProviderError);
      expect(error.retryable).toBe(retryable);
      expect(error.message).toBe("limit reached");
    }
  }),
);

it.effect(
  "layerRemoteProvider -- fails with a retryable error when the server can't be reached",
  () =>
    Effect.gen(function* () {
      const error = yield* ModelProvider.use((provider) => provider.complete(REQUEST)).pipe(
        Effect.provide(layerRemoteProvider(SERVER_URL)),
        Effect.provideService(FetchHttpClient.Fetch, () =>
          Promise.reject(new TypeError("fetch failed")),
        ),
        Effect.flip,
      );
      expect(error).toBeInstanceOf(ModelProviderError);
      expect(error.retryable).toBe(true);
    }),
);
