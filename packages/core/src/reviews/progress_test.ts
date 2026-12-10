import { assertEquals, assertStrictEquals } from "@std/assert";
import { test } from "vitest";

import {
  applyTraceEvent,
  feedTraceEvent,
  initialProgress,
  progressFeed,
  type ReviewProgress,
} from "./progress.ts";
import type { TraceEvent } from "./trace/types.ts";
import type { ReviewPlan } from "./types.ts";

const plan: ReviewPlan = new Map([
  [
    "mechanics",
    [
      "mechanics.propose",
      "mechanics.commit",
      "mechanics.repair1.gate",
      "mechanics.repair1.propose",
      "mechanics.commit1",
      "mechanics.collect",
    ],
  ],
  ["summary", ["summary"]],
]);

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
const committed = (nodeId: string, placed: number, rejected = 0): TraceEvent => ({
  ...at,
  seq: seq++,
  type: "custom",
  nodeId,
  event: {
    type: "commit",
    placed: Array.from({ length: placed }, () => ({
      selectedText: "a",
      comment: "c",
      label: "grammar",
      markId: "m",
      line: 1,
    })),
    rejected: Array.from({ length: rejected }, () => ({
      selectedText: "b",
      comment: "c",
      label: "grammar",
      reason: "selected text not found",
    })),
  },
});

const fold = (events: TraceEvent[], from: ReviewProgress = initialProgress(plan)) =>
  events.reduce((progress, event) => applyTraceEvent(plan, progress, event), from);

const states = (progress: ReviewProgress) => progress.units.map((u) => u.state);

test("progress -- starts with every unit pending", () => {
  assertEquals(initialProgress(plan), {
    units: [
      { id: "mechanics", state: "pending" },
      { id: "summary", state: "pending" },
    ],
    marksPlaced: 0,
  });
});

test("progress -- a unit runs until its last node completes", () => {
  const midway = fold([start("mechanics.propose"), completed("mechanics.propose")]);
  assertEquals(states(midway), ["running", "pending"]);

  const done = fold([start("mechanics.collect"), completed("mechanics.collect")], midway);
  assertEquals(states(done), ["completed", "pending"]);
});

test("progress -- counts placed marks across commit and repair rounds", () => {
  const progress = fold([committed("mechanics.commit", 2, 1), committed("mechanics.commit1", 1)]);
  assertEquals(progress.marksPlaced, 3);
});

test("progress -- a failure fails the unit, and a blocked last node blocks the next", () => {
  const progress = fold([
    start("mechanics.propose"),
    failed("mechanics.propose"),
    blocked("mechanics.collect"),
    blocked("summary"),
  ]);
  assertEquals(states(progress), ["failed", "blocked"]);
});

test("progress -- a failed unit runs again when a resumed run starts its node", () => {
  const stopped = fold([start("mechanics.propose"), failed("mechanics.propose")]);
  const resumed = fold([start("mechanics.propose")], stopped);
  assertEquals(states(resumed), ["running", "pending"]);

  const done = fold([completed("mechanics.propose"), completed("mechanics.collect")], resumed);
  assertEquals(states(done), ["completed", "pending"]);
});

test("progress -- events a reader does not see return the same object", () => {
  const before = fold([start("mechanics.propose")]);
  assertStrictEquals(applyTraceEvent(plan, before, start("content")), before);
  assertStrictEquals(applyTraceEvent(plan, before, start("mechanics.commit")), before);
  assertStrictEquals(applyTraceEvent(plan, before, committed("mechanics.commit", 0, 2)), before);
  assertStrictEquals(
    applyTraceEvent(plan, before, {
      ...at,
      seq: seq++,
      type: "custom",
      nodeId: "mechanics.propose",
      event: { type: "reasoning", text: "thinking" },
    }),
    before,
  );
});

test("progressFeed -- folds a stored trace", () => {
  const { progress } = progressFeed(plan, [
    start("mechanics.collect"),
    committed("mechanics.commit", 2),
    completed("mechanics.collect"),
    start("summary"),
  ]);
  assertEquals(states(progress), ["completed", "running"]);
  assertEquals(progress.marksPlaced, 2);
});

test("progressFeed -- remembers the seq of the last stored event", () => {
  const first = start("mechanics.propose");
  const second = committed("mechanics.commit", 1);
  const feed = progressFeed(plan, [first, second]);
  assertEquals(feed.seq, second.seq);
  assertEquals(feed.progress.marksPlaced, 1);
  assertEquals(progressFeed(plan, []).seq, -1);
});

test("feedTraceEvent -- an event the feed already includes counts once", () => {
  const event = committed("mechanics.commit", 2);
  const feed = progressFeed(plan, [event]);
  assertStrictEquals(feedTraceEvent(feed, event), feed);
  assertEquals(feedTraceEvent(feed, event).progress.marksPlaced, 2);
});

test("feedTraceEvent -- advances the seq, keeping progress when nothing a user sees changed", () => {
  const feed = progressFeed(plan, [start("mechanics.propose")]);

  const quiet = start("mechanics.commit");
  const afterQuiet = feedTraceEvent(feed, quiet);
  assertEquals(afterQuiet.seq, quiet.seq);
  assertStrictEquals(afterQuiet.progress, feed.progress);

  const placed = committed("mechanics.commit", 1);
  const afterPlaced = feedTraceEvent(afterQuiet, placed);
  assertEquals(afterPlaced.seq, placed.seq);
  assertEquals(afterPlaced.progress.marksPlaced, 1);
});
