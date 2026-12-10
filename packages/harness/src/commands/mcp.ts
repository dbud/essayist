import { Command } from "@cliffy/command";
import * as NodeStdio from "@effect/platform-node-shared/NodeStdio";
import { Effect } from "effect";

import { serve } from "#/mcp/server.ts";

import { type HarnessGlobals, runHarness } from "./harness.ts";

export const mcp = new Command<HarnessGlobals>()
  .description("Serve the harness as MCP tools over stdin and stdout.")
  .action((globals) => runHarness(globals, Effect.provide(serve, NodeStdio.layer)));
