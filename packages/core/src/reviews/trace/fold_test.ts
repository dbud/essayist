import { assertEquals, assertThrows } from "@std/assert";
import { Effect } from "effect";
import { test } from "vitest";

import type { FlowEvent } from "#/flow/types.ts";
import { reviewRegistry, type ReviewTypes } from "#/reviews/pipeline/registry.ts";

import { foldCompleted } from "./fold.ts";
import type { TraceEvent } from "./types.ts";

/** Stamps a bare flow event as a trace event. */
function event(seq: number, flow: FlowEvent<ReviewTypes>): TraceEvent {
  return { seq, at: seq, ...flow };
}

test("foldCompleted -- reads completed nodes with what they committed", () => {
  const folded = Effect.runSync(
    foldCompleted(
      [
        event(0, { type: "node_start", nodeId: "content" }),
        event(1, {
          type: "node_end",
          nodeId: "content",
          run: {
            nodeId: "content",
            status: "completed",
            startedAt: 0,
            completedAt: 1,
            artifacts: [{ type: "content", data: "essay", producedBy: "content" }],
          },
        }),
      ],
      reviewRegistry.Artifact,
    ),
  );

  assertEquals(folded.get("content"), [{ type: "content", data: "essay", producedBy: "content" }]);
});

test("foldCompleted -- treats a node that committed nothing as completed", () => {
  const folded = Effect.runSync(
    foldCompleted(
      [
        event(0, {
          type: "node_end",
          nodeId: "repair",
          run: {
            nodeId: "repair",
            status: "completed",
            startedAt: 0,
            completedAt: 1,
            artifacts: [],
          },
        }),
      ],
      reviewRegistry.Artifact,
    ),
  );

  assertEquals(folded.has("repair"), true);
  assertEquals(folded.get("repair"), []);
});

test("foldCompleted -- leaves out failed and skipped nodes", () => {
  const folded = Effect.runSync(
    foldCompleted(
      [
        event(0, {
          type: "node_end",
          nodeId: "bad",
          run: {
            nodeId: "bad",
            status: "failed",
            startedAt: 0,
            completedAt: 1,
            error: "boom",
          },
        }),
        event(1, {
          type: "node_end",
          nodeId: "downstream",
          run: {
            nodeId: "downstream",
            status: "skipped",
            reason: 'dependency "bad" failed: boom',
          },
        }),
      ],
      reviewRegistry.Artifact,
    ),
  );

  assertEquals([...folded.keys()], []);
});

test("foldCompleted -- ignores custom events carrying artifact data", () => {
  const folded = Effect.runSync(
    foldCompleted(
      [
        event(0, {
          type: "custom",
          nodeId: "propose",
          event: { type: "output", output: { type: "marks", data: [] } },
        }),
      ],
      reviewRegistry.Artifact,
    ),
  );

  assertEquals([...folded.keys()], []);
});

test("foldCompleted -- a later node_end for a node wins", () => {
  const folded = Effect.runSync(
    foldCompleted(
      [
        event(0, {
          type: "node_end",
          nodeId: "propose",
          run: {
            nodeId: "propose",
            status: "completed",
            startedAt: 0,
            completedAt: 1,
            artifacts: [{ type: "summary", data: { summary: "first" }, producedBy: "propose" }],
          },
        }),
        event(1, {
          type: "node_end",
          nodeId: "propose",
          run: {
            nodeId: "propose",
            status: "completed",
            startedAt: 2,
            completedAt: 3,
            artifacts: [{ type: "summary", data: { summary: "second" }, producedBy: "propose" }],
          },
        }),
      ],
      reviewRegistry.Artifact,
    ),
  );

  assertEquals(folded.get("propose"), [
    { type: "summary", data: { summary: "second" }, producedBy: "propose" },
  ]);
});

test("foldCompleted -- reads an empty trace as nothing completed", () => {
  assertEquals([...Effect.runSync(foldCompleted([], reviewRegistry.Artifact)).keys()], []);
});

test("foldCompleted -- fails when a node's stored artifacts no longer match their types", () => {
  const folded = foldCompleted(
    [
      event(0, {
        type: "node_end",
        nodeId: "summary",
        run: {
          nodeId: "summary",
          status: "completed",
          startedAt: 0,
          completedAt: 1,
          // Invalid: a summary artifact is an object.
          artifacts: [{ type: "summary", data: "plain text", producedBy: "summary" } as never],
        },
      }),
    ],
    reviewRegistry.Artifact,
  );

  assertThrows(() => Effect.runSync(folded), Error, 'node "summary" no longer match their types');
});
