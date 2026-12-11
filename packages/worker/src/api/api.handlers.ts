import { Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import type { WorkerEnv } from "#/env.ts";
import { runtime, runtimeLayer } from "#/runtime.ts";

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

const handlers = new Map<WorkerEnv, RequestHandler>();

export function apiHandler(request: Request, env: WorkerEnv): Promise<Response> {
  const handler = handlers.getOrInsertComputed(
    env,
    (e) =>
      HttpRouter.toWebHandler(
        layerApi.pipe(Layer.provide(runtimeLayer(e)), Layer.provide(HttpServer.layerServices)),
        { memoMap: runtime(e).memoMap },
      ).handler,
  );
  return handler(request);
}
