import { Cache, Cause, Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import type { WorkerEnv } from "#/env.ts";
import { logLayer } from "#/log.ts";
import { runtime, runtimeLayer } from "#/runtime.ts";
import { layerSentry } from "#/sentry.ts";

import { adminHandlers } from "./admin.handlers.ts";
import { api } from "./api.ts";
import { adminMiddleware, sessionMiddleware } from "./sessionMiddleware.ts";
import { userHandlers } from "./user.handlers.ts";
import { workspaceHandlers } from "./workspaces.handlers.ts";

const layerApi = HttpApiBuilder.layer(api).pipe(
  Layer.provide(userHandlers),
  Layer.provide(workspaceHandlers),
  Layer.provide(adminHandlers),
  Layer.provide(sessionMiddleware),
  Layer.provide(adminMiddleware),
);

type RequestHandler = (request: Request) => Promise<Response>;

const handlers = Effect.runSync(
  Cache.make<WorkerEnv, RequestHandler>({
    capacity: Number.MAX_SAFE_INTEGER,
    lookup: (e: WorkerEnv) =>
      Effect.sync(
        () =>
          HttpRouter.toWebHandler(
            layerApi.pipe(Layer.provide(runtimeLayer(e)), Layer.provide(HttpServer.layerServices)),
            { memoMap: runtime(e).memoMap },
          ).handler,
      ),
  }),
);

export function apiHandler(request: Request, e: WorkerEnv): Promise<Response> {
  const program = Effect.gen(function* () {
    const handler = yield* Cache.get(handlers, e);
    return yield* Effect.tryPromise({
      try: () => handler(request),
      catch: (cause) => cause,
    });
  }).pipe(
    Effect.withErrorReporting,
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logError("api handler failed", { cause: Cause.pretty(cause) }),
        new Response("internal error", { status: 500 }),
      ),
    ),
    Effect.provide([logLayer, layerSentry]),
  );
  return Effect.runPromise(program);
}
