import { captureException } from "@sentry/cloudflare";
import { Cache, Cause, Effect, ErrorReporter, Layer, Result } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { adminMiddleware, sessionMiddleware } from "#/api/sessionMiddleware.ts";
import type { WorkerEnv } from "#/env.ts";
import { logLayer } from "#/log.ts";
import { runtime, runtimeLayer } from "#/runtime.ts";

import { adminHandlers } from "./admin.handlers.ts";
import { api } from "./api.ts";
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

const sentryReporter: ErrorReporter.ErrorReporter = {
  [ErrorReporter.TypeId]: ErrorReporter.TypeId,
  report: ({ cause }) => {
    const defect = Cause.findDefect(cause);
    if (Result.isSuccess(defect)) captureException(defect.success);
  },
};

const handlers = Effect.runSync(
  Cache.make<WorkerEnv, RequestHandler>({
    capacity: Number.MAX_SAFE_INTEGER,
    lookup: (e: WorkerEnv) =>
      Effect.sync(
        () =>
          HttpRouter.toWebHandler(
            layerApi.pipe(
              Layer.provide(runtimeLayer(e)),
              Layer.provide(HttpServer.layerServices),
              Layer.provide(ErrorReporter.layer([sentryReporter])),
            ),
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
    Effect.catchCause((cause) =>
      Effect.gen(function* () {
        yield* Effect.logError("api handler failed", { cause: Cause.pretty(cause) });
        const defect = Cause.findDefect(cause);
        if (Result.isSuccess(defect)) captureException(defect.success);
        else captureException(Cause.pretty(cause));
        return new Response("internal error", { status: 500 });
      }),
    ),
    Effect.provide(logLayer),
  );
  return Effect.runPromise(program);
}
