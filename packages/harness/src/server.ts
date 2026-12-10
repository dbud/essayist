import { layerWakeStaleRuns } from "@essayist/core";
import { Cause, Effect, Fiber, Layer } from "effect";
import { McpProtocol, McpServer } from "effect/ai";

import pkg from "#package.json" with { type: "json" };

import { layerTools } from "./tools.ts";

const layerServer = McpServer.layerStdio({
  name: pkg.name,
  version: pkg.version,
  protocols: [McpProtocol.v2025_11_25],
  registrations: layerTools,
});

/** Serves the MCP tools over stdin and stdout until the client closes stdin. */
export const serve = Effect.gen(function* () {
  // on a closed stdin, the server interrupts the fiber that started it
  const server = yield* Effect.forkChild(Layer.launch(layerServer));
  yield* Fiber.join(server).pipe(Effect.catchCauseIf(Cause.hasInterruptsOnly, () => Effect.void));
}).pipe(Effect.provide(layerWakeStaleRuns));
