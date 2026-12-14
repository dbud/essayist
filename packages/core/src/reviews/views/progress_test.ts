import { layer } from "@effect/vitest";
import { assertEquals, assertInstanceOf, assertStrictEquals } from "@std/assert";
import { Effect } from "effect";
import { test } from "vitest";

import { Files } from "#/files/service.ts";
import { ReviewRunMissingError, ReviewRuns } from "#/reviews/service.ts";
import { layerTestWorkspace } from "#/reviews/testing.ts";
import { TraceEvents } from "#/reviews/trace/service.ts";
import type { TraceEvent } from "#/reviews/trace/types.ts";
import type { CompiledPass } from "#/reviews/types.ts";

import {
  applyTraceEvent,
  feedTraceEvent,
  initialProgress,
  loadProgressFeed,
  progressFeed,
  type ReviewProgress,
} from "./progress.ts";

const node = (id: string, kind: string) => ({ id, kind, dependsOn: [], config: {} });

const compiled: CompiledPass = {
  graph: {
    nodes: [
      node("mechanics.call", "call"),
      node("mechanics.commit", "marks.commit"),
      node("mechanics.repair1", "call"),
      node("mechanics.commit1", "marks.commit"),
      node("mechanics", "forward"),
      node("summary", "call"),
    ],
  },
  plan: new Map([
    [
      "mechanics",
      ["mechanics.call", "mechanics.commit", "mechanics.repair1", "mechanics.commit1", "mechanics"],
    ],
    ["summary", ["summary"]],
  ]),
};

let seq = 0;
const at = { seq: 0, at: 0 };
const start = (nodeId: string): TraceEvent => ({ ...at, seq: seq++, type: "node_start", nodeId });
const completed = (nodeId: string): TraceEvent => ({
  ...at,
  seq: seq++,
  type: "node_end",
  nodeId,
  run: { nodeId, status: "completed", startedAt: 0, completedAt: 0, artifacts: [] },
});
const failed = (nodeId: string): TraceEvent => ({
  ...at,
  seq: seq++,
  type: "node_end",
  nodeId,
  run: { nodeId, status: "failed", startedAt: 0, completedAt: 0, error: "boom" },
});
const blocked = (nodeId: string): TraceEvent => ({
  ...at,
  seq: seq++,
  type: "node_end",
  nodeId,
  run: { nodeId, status: "blocked", reason: "upstream failure" },
});
const marks = (count: number) =>
  Array.from({ length: count }, () => ({
    selectedText: "a",
    comment: "c",
    label: "grammar",
    line: 1,
  }));
const committed = (nodeId: string, placed: number, rejected = 0): TraceEvent => ({
  ...at,
  seq: seq++,
  type: "node_end",
  nodeId,
  run: {
    nodeId,
    status: "completed",
    startedAt: 0,
    completedAt: 0,
    artifacts: [
      { type: "marks", data: marks(placed), producedBy: nodeId },
      {
        type: "marks.rejected",
        data: marks(rejected).map((mark) => ({ ...mark, reason: "selected text not found" })),
        producedBy: nodeId,
      },
    ],
  },
});

const fold = (events: TraceEvent[], from: ReviewProgress = initialProgress(compiled.plan)) =>
  events.reduce((progress, event) => applyTraceEvent(compiled, progress, event), from);

const states = (progress: ReviewProgress) => progress.steps.map((step) => step.state);

test("progress -- starts with every step pending", () => {
  assertEquals(initialProgress(compiled.plan), {
    steps: [
      { id: "mechanics", state: "pending" },
      { id: "summary", state: "pending" },
    ],
    marksPlaced: 0,
  });
});

test("progress -- a step runs until its last node completes", () => {
  const midway = fold([start("mechanics.call"), completed("mechanics.call")]);
  assertEquals(states(midway), ["running", "pending"]);

  const done = fold([start("mechanics"), completed("mechanics")], midway);
  assertEquals(states(done), ["completed", "pending"]);
});

test("progress -- counts placed marks across commit and repair rounds", () => {
  const progress = fold([committed("mechanics.commit", 2, 1), committed("mechanics.commit1", 1)]);
  assertEquals(progress.marksPlaced, 3);
});

test("progress -- the marks a step passes on count once", () => {
  const progress = fold([committed("mechanics.commit", 2), committed("mechanics", 2)]);
  assertEquals(progress.marksPlaced, 2);
});

test("progress -- a failure fails the step, and a blocked last node blocks the next", () => {
  const progress = fold([
    start("mechanics.call"),
    failed("mechanics.call"),
    blocked("mechanics"),
    blocked("summary"),
  ]);
  assertEquals(states(progress), ["failed", "blocked"]);
});

test("progress -- a failed step runs again when a resumed run starts its node", () => {
  const stopped = fold([start("mechanics.call"), failed("mechanics.call")]);
  const resumed = fold([start("mechanics.call")], stopped);
  assertEquals(states(resumed), ["running", "pending"]);

  const done = fold([completed("mechanics.call"), completed("mechanics")], resumed);
  assertEquals(states(done), ["completed", "pending"]);
});

test("progress -- events a reader does not see return the same object", () => {
  const before = fold([start("mechanics.call")]);
  assertStrictEquals(applyTraceEvent(compiled, before, start("essay")), before);
  assertStrictEquals(applyTraceEvent(compiled, before, start("mechanics.commit")), before);
  assertStrictEquals(
    applyTraceEvent(compiled, before, committed("mechanics.commit", 0, 2)),
    before,
  );
  assertStrictEquals(
    applyTraceEvent(compiled, before, {
      ...at,
      seq: seq++,
      type: "custom",
      nodeId: "mechanics.call",
      event: { type: "reasoning", text: "thinking" },
    }),
    before,
  );
});

test("progressFeed -- folds a stored trace", () => {
  const { progress } = progressFeed(compiled, [
    start("mechanics"),
    committed("mechanics.commit", 2),
    completed("mechanics"),
    start("summary"),
  ]);
  assertEquals(states(progress), ["completed", "running"]);
  assertEquals(progress.marksPlaced, 2);
});

test("progressFeed -- remembers the seq of the last stored event", () => {
  const first = start("mechanics.call");
  const second = committed("mechanics.commit", 1);
  const feed = progressFeed(compiled, [first, second]);
  assertEquals(feed.seq, second.seq);
  assertEquals(feed.progress.marksPlaced, 1);
  assertEquals(progressFeed(compiled, []).seq, -1);
});

test("feedTraceEvent -- an event the feed already includes counts once", () => {
  const event = committed("mechanics.commit", 2);
  const feed = progressFeed(compiled, [event]);
  assertStrictEquals(feedTraceEvent(feed, event), feed);
  assertEquals(feedTraceEvent(feed, event).progress.marksPlaced, 2);
});

test("feedTraceEvent -- advances the seq, keeping progress when nothing a user sees changed", () => {
  const feed = progressFeed(compiled, [start("mechanics.call")]);

  const quiet = start("mechanics.commit");
  const afterQuiet = feedTraceEvent(feed, quiet);
  assertEquals(afterQuiet.seq, quiet.seq);
  assertStrictEquals(afterQuiet.progress, feed.progress);

  const placed = committed("mechanics.commit", 1);
  const afterPlaced = feedTraceEvent(afterQuiet, placed);
  assertEquals(afterPlaced.seq, placed.seq);
  assertEquals(afterPlaced.progress.marksPlaced, 1);
});

/** A running review of two steps, with a trace of the first starting and the second placing a
 * mark. */
const tracedRun = Effect.gen(function* () {
  const { file, version } = yield* Effect.orDie(
    Files.use((files) => files.createAt("essay.md", "hello world")),
  );
  const run = yield* Effect.orDie(
    ReviewRuns.use((runs) =>
      runs.createRun({
        fileId: file.id,
        versionId: version.id,
        reviewPassId: "pass",
        compiled: {
          graph: {
            nodes: [
              node("analyze", "call"),
              node("mechanics.call", "call"),
              node("mechanics.commit", "marks.commit"),
              node("mechanics", "forward"),
            ],
          },
          plan: new Map([
            ["analyze", ["analyze"]],
            ["mechanics", ["mechanics.call", "mechanics.commit", "mechanics"]],
          ]),
        },
      }),
    ),
  );
  const traces = yield* TraceEvents;
  yield* traces.append(run.id, { seq: 0, at: 0, type: "node_start", nodeId: "analyze" });
  yield* traces.append(run.id, {
    seq: 1,
    at: 1,
    type: "node_end",
    nodeId: "mechanics.commit",
    run: {
      nodeId: "mechanics.commit",
      status: "completed",
      startedAt: 0,
      completedAt: 1,
      artifacts: [
        {
          type: "marks",
          data: [{ selectedText: "a", comment: "c", label: "grammar", line: 1 }],
          producedBy: "mechanics.commit",
        },
        { type: "marks.rejected", data: [], producedBy: "mechanics.commit" },
      ],
    },
  });
  return run;
});

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("loadProgressFeed -- folds the stored trace over the steps of the compiled pass", () =>
    Effect.gen(function* () {
      const run = yield* tracedRun;

      const feed = yield* loadProgressFeed(run);

      assertEquals(feed.seq, 1);
      assertEquals(feed.progress, {
        steps: [
          { id: "analyze", state: "running" },
          { id: "mechanics", state: "running" },
        ],
        marksPlaced: 1,
      });
    }),
  );

  it.effect("loadProgressFeed -- fails for a missing run", () =>
    Effect.gen(function* () {
      assertInstanceOf(yield* Effect.flip(loadProgressFeed({ id: "nope" })), ReviewRunMissingError);
    }),
  );
});
