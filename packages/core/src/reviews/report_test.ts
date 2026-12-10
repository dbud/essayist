import { expect, test } from "vitest";

import type { Artifact } from "#/flow/artifact.ts";
import type { FlowEvent } from "#/flow/runner.ts";

import type { ReviewNodeEvent } from "./pipeline/events.ts";
import { runReport } from "./report.ts";
import type { ReviewPlan } from "./types.ts";

const plan: ReviewPlan = new Map([
  ["mechanics", ["mechanics.call", "mechanics.commit", "mechanics.repair1", "mechanics.commit1"]],
  ["argument", ["argument.call"]],
  ["summary", ["summary"]],
]);

const report = (events: FlowEvent<ReviewNodeEvent>[]) =>
  runReport(
    plan,
    events.map((event, seq) => ({ ...event, seq, at: seq })),
  );

/** A completed node with its events. */
const node = (nodeId: string, ...events: ReviewNodeEvent[]) => nodeWith(nodeId, [], events);

function nodeWith(
  nodeId: string,
  artifacts: Artifact[],
  events: ReviewNodeEvent[] = [],
): FlowEvent<ReviewNodeEvent>[] {
  return [
    { type: "node_start", nodeId },
    ...events.map((event) => ({ type: "custom" as const, nodeId, event })),
    {
      type: "node_end",
      nodeId,
      run: { nodeId, status: "completed", startedAt: 0, completedAt: 1, artifacts },
    },
  ];
}

const mark = (selectedText: string) => ({ selectedText, comment: "Vague.", label: "grammar" });

const call: ReviewNodeEvent = {
  type: "model_call",
  call: { model: "m/a", durationMs: 5, usage: { inputTokens: 10, outputTokens: 2 } },
};

test("runReport -- keeps the marks of the first reply and of the repair apart", () => {
  const first: ReviewNodeEvent = {
    type: "commit",
    placed: [{ ...mark("one"), markId: "1", line: 1 }],
    rejected: [{ ...mark("two"), reason: "not found" }],
  };
  const repair: ReviewNodeEvent = {
    type: "commit",
    placed: [{ ...mark("too"), markId: "2", line: 1 }],
    rejected: [],
  };

  const { steps, totals } = report([
    ...node("mechanics.call", call),
    ...node("mechanics.commit", first),
    ...node("mechanics.repair1", call),
    ...node("mechanics.commit1", repair),
  ]);

  expect(steps[0]).toEqual({
    id: "mechanics",
    state: "completed",
    commits: [first, repair],
    invalidReplies: [],
    outputs: [],
  });
  expect(totals).toMatchObject({ modelCalls: 2, inputTokens: 20, outputTokens: 4 });
});

test("runReport -- lists the replies that did not fit the schema in their step", () => {
  const invalid: ReviewNodeEvent = { type: "repair", raw: "Sure!", error: "not JSON" };

  const { steps } = report(node("argument.call", call, invalid, call));

  expect(steps.map(({ id, invalidReplies }) => [id, invalidReplies])).toEqual([
    ["mechanics", []],
    ["argument", [invalid]],
    ["summary", []],
  ]);
});

test("runReport -- lists the steps of an unfinished run in the order of the pass", () => {
  const { steps } = report([
    ...node("argument.call"),
    { type: "node_start", nodeId: "mechanics.call" },
  ]);

  expect(steps.map(({ id, state }) => [id, state])).toEqual([
    ["mechanics", "running"],
    ["argument", "completed"],
    ["summary", "pending"],
  ]);
});

test("runReport -- shows what the last node of a step wrote, apart from marks", () => {
  const summary: Artifact = { type: "summary", data: { summary: "Fine." }, producedBy: "summary" };
  const marks: Artifact = { type: "marks", data: [], producedBy: "mechanics.commit1" };

  const { steps } = report([
    ...nodeWith("mechanics.call", [{ ...summary, producedBy: "mechanics.call" }]),
    ...nodeWith("mechanics.commit1", [marks]),
    ...nodeWith("summary", [summary]),
  ]);

  expect(steps.map(({ id, outputs }) => [id, outputs])).toEqual([
    ["mechanics", []],
    ["argument", []],
    ["summary", [summary]],
  ]);
});
