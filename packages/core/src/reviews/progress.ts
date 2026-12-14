/**
 * The progress of a review shown to the user: the state of each unit and the count of placed marks.
 * Built from the `node_start` and `node_end` events of the trace. Status and timestamps stay on
 * the run.
 */

import { Result, Schema } from "effect";

import type { FlowGraph } from "#/flow/graph.ts";
import type { NodeRun } from "#/flow/runner.ts";

import { committedMarks, marksCommit } from "./outputs/marks.ts";
import type { TraceEvent } from "./trace/types.ts";
import type { CompiledPass, ReviewPlan } from "./types.ts";

// Node run statuses, plus the two states of a unit that hasn't ended.
const UNIT_STATES = [
  "pending",
  "running",
  "completed",
  "failed",
  "skipped",
  "blocked",
] as const satisfies readonly ("pending" | "running" | NodeRun["status"])[];

const UnitState = Schema.Literals(UNIT_STATES);
export type UnitState = typeof UnitState.Type;

type NodeEvent = Extract<TraceEvent, { type: "node_start" | "node_end" }>;

export const ReviewProgress = Schema.Struct({
  units: Schema.Array(Schema.Struct({ id: Schema.String, state: UnitState })),
  marksPlaced: Schema.Int,
});
export type ReviewProgress = Schema.Schema.Type<typeof ReviewProgress>;

export function initialProgress(plan: ReviewPlan): ReviewProgress {
  return {
    units: plan
      .keys()
      .map((id) => ({ id, state: "pending" as const }))
      .toArray(),
    marksPlaced: 0,
  };
}

/**
 * Returns the same object when the event doesn't change the progress, so callers can skip sending
 * an update. Any failed node fails its unit; the last node completing, being skipped or being
 * blocked ends the unit with that status. An ended unit changes again only when a resumed run
 * starts one of its nodes. A completed commit node adds its placed marks.
 */
export function applyTraceEvent(
  { graph, plan }: CompiledPass,
  progress: ReviewProgress,
  event: TraceEvent,
): ReviewProgress {
  if (event.type === "custom") return progress;
  const placed = placedBy(graph, event);
  const counted =
    placed === 0 ? progress : { ...progress, marksPlaced: progress.marksPlaced + placed };
  return withUnitState(plan, counted, event);
}

function placedBy(graph: FlowGraph, event: NodeEvent): number {
  if (event.type !== "node_end" || event.run.status !== "completed") return 0;
  const node = graph.nodes.find(({ id }) => id === event.nodeId);
  if (node?.kind !== marksCommit.kind) return 0;
  return Result.getOrThrow(committedMarks(event.run.artifacts)).placed.length;
}

function withUnitState(
  plan: ReviewPlan,
  progress: ReviewProgress,
  event: NodeEvent,
): ReviewProgress {
  const index = progress.units.findIndex((unit) => plan.get(unit.id)?.includes(event.nodeId));
  if (index === -1) return progress;
  const { id, state } = progress.units[index];
  const ended = state !== "pending" && state !== "running";
  if (ended && event.type !== "node_start") return progress;

  const next = nextState(state, event, plan.get(id)?.at(-1));
  if (next === state) return progress;
  const units = progress.units.map((unit, i) => (i === index ? { id, state: next } : unit));
  return { ...progress, units };
}

function nextState(state: UnitState, event: NodeEvent, lastNodeId: string | undefined): UnitState {
  if (event.type === "node_start") return "running";
  const { status } = event.run;
  if (status === "failed") return "failed";
  if (event.nodeId === lastNodeId) return status;
  return status === "completed" || status === "skipped" ? "running" : state;
}

/** The progress of a run up to a trace event, with the seq of that event. */
export interface ProgressFeed {
  readonly compiled: CompiledPass;
  readonly progress: ReviewProgress;
  readonly seq: number;
}

export function progressFeed(compiled: CompiledPass, trace: readonly TraceEvent[]): ProgressFeed {
  const progress = trace.reduce(
    (current, event) => applyTraceEvent(compiled, current, event),
    initialProgress(compiled.plan),
  );
  return { compiled, progress, seq: trace.at(-1)?.seq ?? -1 };
}

/**
 * Skips an event that is already in the feed, so a live event that was also in the stored trace
 * counts once. `progress` stays the same object when the event doesn't change it.
 */
export function feedTraceEvent(feed: ProgressFeed, event: TraceEvent): ProgressFeed {
  if (event.seq <= feed.seq) return feed;
  return {
    ...feed,
    progress: applyTraceEvent(feed.compiled, feed.progress, event),
    seq: event.seq,
  };
}
