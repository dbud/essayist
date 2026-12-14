import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import { McpProtocol, McpTest } from "effect/ai";

import { layerTest } from "#/testing.ts";

import { layerTools } from "./tools.ts";

/** Calls a tool as an MCP client. */
const callTool = (name: string, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    const client = yield* McpTest.makeClient(layerTools, {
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
        model: "stub",
      });
      expect(isError).toBe(false);
      expect(content).toMatchObject([{ type: "text", text: expect.stringContaining("completed") }]);
      expect(content).toMatchObject([{ type: "text", text: expect.stringContaining("[grammar]") }]);
    }),
  );

  it.effect("results returns the same report again", () =>
    Effect.gen(function* () {
      const target = { experiment: "tools", pass: "marks", essay: "drafts", model: "stub" };
      const { content } = yield* callTool("run", target);
      expect((yield* callTool("results", target)).content).toEqual(content);
    }),
  );

  it.effect("results finds a run by the reviews it read", () =>
    Effect.gen(function* () {
      const essay = { experiment: "tools", essay: "drafts", model: "stub" };
      yield* callTool("run", { ...essay, pass: "marks" });
      const judge = { ...essay, pass: "judge", reviews: [{ pass: "marks", model: "stub" }] };
      const { content } = yield* callTool("run", { ...judge, attachments: ["rubric.md"] });
      expect((yield* callTool("results", judge)).content).toEqual(content);
      expect((yield* callTool("results", { ...essay, pass: "judge" })).content).toMatchObject([
        { type: "text", text: 'no run at judge/stub/drafts.md in "tools"' },
      ]);
    }),
  );

  it.effect("run reports a missing pass as an error of the tool", () =>
    Effect.gen(function* () {
      const { isError, content } = yield* callTool("run", {
        experiment: "tools",
        pass: "absent",
        essay: "drafts",
        model: "stub",
      });
      expect(isError).toBe(true);
      expect(content).toMatchObject([
        { type: "text", text: expect.stringContaining("passes/absent.yaml") },
      ]);
    }),
  );

  it.effect("status shows the steps of each review", () =>
    Effect.gen(function* () {
      yield* callTool("run", {
        experiment: "tools",
        pass: "marks",
        essay: "drafts",
        model: "stub",
      });
      const { content } = yield* callTool("status", { experiment: "tools" });
      expect(content).toMatchObject([
        {
          type: "text",
          text: expect.stringMatching(
            /^marks\/stub\/drafts\.md: run \S+ completed, \d+ marks?\n {2}mark completed$/,
          ),
        },
      ]);
    }),
  );

  it.effect("status names the known experiments when the name is unknown", () =>
    Effect.gen(function* () {
      yield* callTool("run", {
        experiment: "tools",
        pass: "marks",
        essay: "drafts",
        model: "stub",
      });
      const { isError, content } = yield* callTool("status", { experiment: "tolls" });
      expect(isError).toBe(true);
      expect(content).toMatchObject([
        { type: "text", text: 'no experiment "tolls", known: tools' },
      ]);
    }),
  );
});
