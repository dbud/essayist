import { Command } from "@cliffy/command";
import * as NodeStdio from "@effect/platform-node-shared/NodeStdio";
import { Effect } from "effect";

import { type HarnessGlobals, runHarness } from "#/harness.ts";
import { serve } from "#/server.ts";

export const mcp = new Command<HarnessGlobals>()
  .description("Serve the harness as MCP tools over stdin and stdout.")
  .action(({ folder }) => runHarness(folder, serve(folder).pipe(Effect.provide(NodeStdio.layer))));
