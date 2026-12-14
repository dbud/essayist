import { assertEquals } from "@std/assert";
import { test } from "vitest";

import type { FlowEvent } from "#/flow/runner.ts";
import type { CallEvent } from "#/reviews/pipeline/steps/call.ts";

import type { TraceEvent } from "./types.ts";
import { groupTraceNodes } from "./view.ts";

/** Stamps seq and a wall clock so folds see realistic trace entries. */
function trace(events: FlowEvent<CallEvent>[]): TraceEvent[] {
  return events.map((event, seq) => ({ ...event, seq, at: 100 + seq }));
}

test("groupTraceNodes -- groups custom events under their node", () => {
  const { nodes } = groupTraceNodes(
    trace([
      { type: "node_start", nodeId: "analyze" },
      {
        type: "custom",
        nodeId: "analyze",
        event: { type: "prompt", system: "", prompt: "read" },
      },
      {
        type: "custom",
        nodeId: "analyze",
        event: { type: "reasoning", text: "thinking" },
      },
      {
        type: "node_end",
        nodeId: "analyze",
        run: {
          nodeId: "analyze",
          status: "completed",
          startedAt: 100,
          completedAt: 140,
          artifacts: [],
        },
      },
    ]),
  );

  assertEquals(nodes.length, 1);
  assertEquals(nodes[0].nodeId, "analyze");
  assertEquals(
    nodes[0].events.map((e) => e.type),
    ["prompt", "reasoning"],
  );
  assertEquals(nodes[0].status, "completed");
  assertEquals(nodes[0].completedAt, 140);
});

test("groupTraceNodes -- keeps node order as first-start order", () => {
  const { nodes } = groupTraceNodes(
    trace([
      { type: "node_start", nodeId: "essay" },
      {
        type: "node_end",
        nodeId: "essay",
        run: {
          nodeId: "essay",
          status: "completed",
          startedAt: 100,
          completedAt: 110,
          artifacts: [],
        },
      },
      { type: "node_start", nodeId: "analyze" },
      {
        type: "node_end",
        nodeId: "analyze",
        run: {
          nodeId: "analyze",
          status: "completed",
          startedAt: 110,
          completedAt: 200,
          artifacts: [],
        },
      },
    ]),
  );
  assertEquals(
    nodes.map((n) => n.nodeId),
    ["essay", "analyze"],
  );
});

test("groupTraceNodes -- records failure error and block reason", () => {
  const { nodes } = groupTraceNodes(
    trace([
      { type: "node_start", nodeId: "boom" },
      {
        type: "node_end",
        nodeId: "boom",
        run: {
          nodeId: "boom",
          status: "failed",
          startedAt: 100,
          completedAt: 120,
          error: "model refused",
        },
      },
      { type: "node_start", nodeId: "gate" },
      {
        type: "node_end",
        nodeId: "gate",
        run: { nodeId: "gate", status: "blocked", reason: "no failures" },
      },
    ]),
  );
  assertEquals(nodes[0].status, "failed");
  assertEquals(nodes[0].error, "model refused");
  assertEquals(nodes[1].status, "blocked");
  assertEquals(nodes[1].reason, "no failures");
  assertEquals(nodes[1].completedAt, undefined);
});

/** A model_call event carrying the given per-call usage. */
function modelCall(
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cost?: number;
  },
  nodeId = "n",
): FlowEvent<CallEvent> {
  return {
    type: "custom",
    nodeId,
    event: {
      type: "model_call",
      call: {
        model: "openai/gpt-5.2",
        durationMs: 100,
        ...(usage ? { usage } : {}),
      },
    },
  };
}

test("groupTraceNodes -- totals usage across every model call", () => {
  const { totals } = groupTraceNodes(
    trace([
      { type: "node_start", nodeId: "a" },
      modelCall({ inputTokens: 10, outputTokens: 5, cost: 0.25 }, "a"),
      {
        type: "node_end",
        nodeId: "a",
        run: {
          nodeId: "a",
          status: "completed",
          startedAt: 100,
          completedAt: 110,
          artifacts: [],
        },
      },
      { type: "node_start", nodeId: "b" },
      modelCall({ inputTokens: 1, outputTokens: 2 }, "b"),
    ]),
  );
  assertEquals(totals, {
    inputTokens: 11,
    outputTokens: 7,
    cost: 0.25,
    modelCalls: 2,
  });
});

test("groupTraceNodes -- a model call without usage still counts", () => {
  const { totals } = groupTraceNodes(
    trace([{ type: "node_start", nodeId: "a" }, modelCall(undefined, "a")]),
  );
  assertEquals(totals, {
    inputTokens: 0,
    outputTokens: 0,
    cost: 0,
    modelCalls: 1,
  });
});

test("groupTraceNodes -- a node started again gets a new section only after its node_end", () => {
  const failed = (at: number): FlowEvent<CallEvent> => ({
    type: "node_end",
    nodeId: "analyze",
    run: { nodeId: "analyze", status: "failed", startedAt: at, completedAt: at, error: "boom" },
  });
  const { nodes } = groupTraceNodes(
    trace([
      { type: "node_start", nodeId: "analyze" },
      { type: "node_start", nodeId: "analyze" },
      failed(1),
      { type: "node_start", nodeId: "analyze" },
    ]),
  );
  assertEquals(
    nodes.map(({ nodeId, status }) => [nodeId, status]),
    [
      ["analyze", "failed"],
      ["analyze", undefined],
    ],
  );
});

test("groupTraceNodes -- an event of a node without a node_start opens its section", () => {
  const { nodes } = groupTraceNodes(
    trace([
      {
        type: "custom",
        nodeId: "ghost",
        event: { type: "prompt", system: "", prompt: "stray" },
      },
    ]),
  );
  assertEquals(
    nodes.map(({ nodeId, events }) => [nodeId, events.length]),
    [["ghost", 1]],
  );
});

test("groupTraceNodes -- a blocked node opens its own section", () => {
  // A blocked node emits node_end with no node_start, so it must still get a section carrying the
  // reason.
  const { nodes } = groupTraceNodes(
    trace([
      { type: "node_start", nodeId: "structure.propose" },
      {
        type: "node_end",
        nodeId: "structure.propose",
        run: {
          nodeId: "structure.propose",
          status: "failed",
          startedAt: 100,
          completedAt: 200,
          error: "upstream idle timeout",
        },
      },
      {
        type: "node_end",
        nodeId: "structure.collect",
        run: {
          nodeId: "structure.collect",
          status: "blocked",
          reason: 'dependency "structure.propose" failed',
        },
      },
    ]),
  );

  assertEquals(
    nodes.map((n) => n.nodeId),
    ["structure.propose", "structure.collect"],
  );
  const blocked = nodes[1];
  assertEquals(blocked.status, "blocked");
  assertEquals(blocked.reason, 'dependency "structure.propose" failed');
  // A blocked node never ran, so it has no start time of its own.
  assertEquals(blocked.startedAt, undefined);
  assertEquals(blocked.completedAt, undefined);
});

test("groupTraceNodes -- attaches kind when a map is supplied", () => {
  const kindOf = new Map([["analyze", "call"]]);
  const { nodes } = groupTraceNodes(
    trace([
      { type: "node_start", nodeId: "analyze" },
      { type: "node_start", nodeId: "other" },
    ]),
    kindOf,
  );
  assertEquals(nodes[0].kind, "call");
  assertEquals(nodes[1].kind, undefined);
});
