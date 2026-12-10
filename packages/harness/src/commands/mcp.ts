import { Command } from "@cliffy/command";
import * as NodeStdio from "@effect/platform-node-shared/NodeStdio";
import { Cause, Effect, Fiber, Layer } from "effect";
import { McpProtocol, McpServer } from "effect/ai";

import { type HarnessGlobals, runHarness } from "#/harness.ts";
import { layerTools } from "#/tools.ts";
import pkg from "#package.json" with { type: "json" };

export const mcp = new Command<HarnessGlobals>()
  .description("Serve the harness as MCP tools over stdin and stdout.")
  .action(({ folder }) => {
    const server = McpServer.layerStdio({
      name: pkg.name,
      version: pkg.version,
      protocols: [McpProtocol.v2025_11_25],
      registrations: layerTools(folder),
    }).pipe(Layer.provide(NodeStdio.layer));
    return runHarness(folder, untilClosed(server));
  });

/** Runs a server until the client closes stdin. The server then interrupts its own fiber. */
const untilClosed = <E, R>(server: Layer.Layer<never, E, R>) =>
  Effect.forkChild(Layer.launch(server)).pipe(
    Effect.flatMap(Fiber.join),
    Effect.catchCauseIf(Cause.hasInterruptsOnly, () => Effect.void),
  );
