import { expect, test } from "vitest";

import type { Artifact } from "#/flow/artifact.ts";
import type { FlowEvent } from "#/flow/runner.ts";
import type { CommittedMarks } from "#/reviews/outputs/marks.ts";
import type { CallEvent } from "#/reviews/steps/call.ts";
import type { CompiledPass } from "#/reviews/types.ts";

import { runReport } from "./report.ts";

const kinds = {
  "mechanics.call": "call",
  "mechanics.commit": "marks.commit",
  "mechanics.repair1": "call",
  "mechanics.commit1": "marks.commit",
  mechanics: "forward",
  "argument.call": "call",
  summary: "call",
};

const compiled: CompiledPass = {
  graph: {
    nodes: Object.entries(kinds).map(([id, kind]) => ({ id, kind, dependsOn: [], config: {} })),
  },
  plan: new Map([
    [
      "mechanics",
      ["mechanics.call", "mechanics.commit", "mechanics.repair1", "mechanics.commit1", "mechanics"],
    ],
    ["argument", ["argument.call"]],
    ["summary", ["summary"]],
  ]),
};

const report = (events: FlowEvent<CallEvent>[]) =>
  runReport(
    compiled,
    events.map((event, seq) => ({ ...event, seq, at: seq })),
  );

/** A completed node with its events. */
const node = (nodeId: string, ...events: CallEvent[]) => nodeWith(nodeId, [], events);

function nodeWith(
  nodeId: string,
  artifacts: Artifact[],
  events: CallEvent[] = [],
): FlowEvent<CallEvent>[] {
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

/** A completed commit node, with the marks of `commit` as its artifacts. */
const commitNode = (nodeId: string, { placed, rejected }: CommittedMarks) =>
  nodeWith(nodeId, [
    { type: "marks", data: placed, producedBy: nodeId },
    { type: "marks.rejected", data: rejected, producedBy: nodeId },
  ]);

const mark = (selectedText: string) => ({ selectedText, comment: "Vague.", label: "grammar" });

const call: CallEvent = {
  type: "model_call",
  call: { model: "m/a", durationMs: 5, usage: { inputTokens: 10, outputTokens: 2 } },
};

test("runReport -- keeps the marks of the first reply and of the repair apart", () => {
  const first: CommittedMarks = {
    placed: [{ ...mark("one"), line: 1 }],
    rejected: [{ ...mark("two"), reason: "not found" }],
  };
  const repair: CommittedMarks = { placed: [{ ...mark("too"), line: 1 }], rejected: [] };

  const { steps, totals } = report([
    ...node("mechanics.call", call),
    ...commitNode("mechanics.commit", first),
    ...node("mechanics.repair1", call),
    ...commitNode("mechanics.commit1", repair),
  ]);

  expect(steps[0]).toEqual({
    id: "mechanics",
    state: "running",
    commits: [first, repair],
    invalidReplies: [],
    outputs: [],
  });
  expect(totals).toMatchObject({ modelCalls: 2, inputTokens: 20, outputTokens: 4 });
});

test("runReport -- lists the replies that did not fit the schema in their step", () => {
  const invalid: CallEvent = { type: "invalid_reply", raw: "Sure!", error: "not JSON" };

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

test("runReport -- shows what the last node of a step wrote", () => {
  const summary: Artifact = { type: "summary", data: { summary: "Fine." }, producedBy: "summary" };
  const marks: Artifact = { type: "marks", data: [], producedBy: "mechanics" };

  const { steps } = report([
    ...nodeWith("mechanics.call", [{ ...summary, producedBy: "mechanics.call" }]),
    ...nodeWith("mechanics", [marks]),
    ...nodeWith("summary", [summary]),
  ]);

  expect(steps.map(({ id, outputs }) => [id, outputs])).toEqual([
    ["mechanics", [marks]],
    ["argument", []],
    ["summary", [summary]],
  ]);
});
