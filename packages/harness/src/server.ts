import { layerWakeStaleRuns } from "@essayist/core";
import { Cause, Effect, Fiber, Layer } from "effect";
import { McpProtocol, McpServer } from "effect/ai";

import pkg from "#package.json" with { type: "json" };

import { layerTools } from "./tools.ts";

/** Serves the MCP tools over stdin and stdout until the client closes stdin. */
export const serve = Effect.fn("serve")(function* (root: string) {
  const server = McpServer.layerStdio({
    name: pkg.name,
    version: pkg.version,
    protocols: [McpProtocol.v2025_11_25],
    registrations: layerTools(root),
  });
  // on a closed stdin, the server interrupts the fiber that started it
  const running = yield* Effect.forkChild(Layer.launch(server));
  yield* Fiber.join(running).pipe(Effect.catchCauseIf(Cause.hasInterruptsOnly, () => Effect.void));
}, Effect.provide(layerWakeStaleRuns));
