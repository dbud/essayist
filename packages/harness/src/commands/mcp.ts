import { Command } from "effect/cli";

import { serve } from "#/mcp/server.ts";

export const mcp = Command.make("mcp", {}, () => serve).pipe(
  Command.withDescription("Serve the harness as MCP tools over stdin and stdout."),
);
