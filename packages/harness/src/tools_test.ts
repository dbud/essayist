import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import { McpProtocol, McpTest } from "effect/ai";

import { Folder, layerTest } from "./testing.ts";
import { layerTools } from "./tools.ts";

/** Calls a tool as an MCP client. */
const callTool = (name: string, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    const client = yield* McpTest.makeClient(layerTools(yield* Folder), {
      protocols: [McpProtocol.v2025_11_25],
    });
    return yield* client.callTool({ name, arguments: args });
  });

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("run returns the report of a finished review", () =>
    Effect.gen(function* () {
      const { isError, content } = yield* callTool("run", {
        experiment: "tools",
        pass: "marks",
        essay: "drafts",
      });
      expect(isError).toBe(false);
      expect(content).toMatchObject([{ type: "text", text: expect.stringContaining("completed") }]);
      expect(content).toMatchObject([{ type: "text", text: expect.stringContaining("[grammar]") }]);
    }),
  );

  it.effect("run reports a missing pass as an error of the tool", () =>
    Effect.gen(function* () {
      const { isError, content } = yield* callTool("run", {
        experiment: "tools",
        pass: "absent",
        essay: "drafts",
      });
      expect(isError).toBe(true);
      expect(content).toMatchObject([
        { type: "text", text: expect.stringContaining("passes/absent.yaml") },
      ]);
    }),
  );
});
