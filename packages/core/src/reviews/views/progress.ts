/**
 * The progress of a review shown to the user: the state of each step and the count of placed marks.
 * Built from the `node_start` and `node_end` events of the trace. Status and timestamps stay on
 * the run.
 */

import { Effect, Result, Schema } from "effect";

import type { FlowGraph } from "#/flow/graph.ts";
import type { NodeRun } from "#/flow/runner.ts";
import { committedMarks, marksCommit } from "#/reviews/outputs/marks.ts";
import type { ReviewRunMissingError, ReviewRuns } from "#/reviews/service.ts";
import { loadTrace } from "#/reviews/trace/load.ts";
import type { TraceEvents } from "#/reviews/trace/service.ts";
import type { TraceEvent } from "#/reviews/trace/types.ts";
import type { CompiledPass, ReviewPlan, ReviewRun } from "#/reviews/types.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

// Node run statuses, plus the two states of an unfinished step.
const STEP_STATES = [
  "pending",
  "running",
  "completed",
  "failed",
  "skipped",
  "blocked",
] as const satisfies readonly ("pending" | "running" | NodeRun["status"])[];

const StepState = Schema.Literals(STEP_STATES);
export type StepState = typeof StepState.Type;

type NodeEvent = Extract<TraceEvent, { type: "node_start" | "node_end" }>;

export const ReviewProgress = Schema.Struct({
  steps: Schema.Array(Schema.Struct({ id: Schema.String, state: StepState })),
  marksPlaced: Schema.Int,
});
export type ReviewProgress = Schema.Schema.Type<typeof ReviewProgress>;

export function initialProgress(plan: ReviewPlan): ReviewProgress {
  return {
    steps: plan
      .keys()
      .map((id) => ({ id, state: "pending" as const }))
      .toArray(),
    marksPlaced: 0,
  };
}

/**
 * Returns the same object when the event doesn't change the progress, so callers can skip sending
 * an update. Any failed node fails its step; the last node completing, being skipped or being
 * blocked ends the step with that status. An ended step changes again only when a resumed run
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
  return withStepState(plan, counted, event);
}

function placedBy(graph: FlowGraph, event: NodeEvent): number {
  if (event.type !== "node_end" || event.run.status !== "completed") return 0;
  const node = graph.nodes.find(({ id }) => id === event.nodeId);
  if (node?.kind !== marksCommit.kind) return 0;
  return Result.getOrThrow(committedMarks(event.run.artifacts)).placed.length;
}

function withStepState(
  plan: ReviewPlan,
  progress: ReviewProgress,
  event: NodeEvent,
): ReviewProgress {
  const index = progress.steps.findIndex((step) => plan.get(step.id)?.includes(event.nodeId));
  if (index === -1) return progress;
  const { id, state } = progress.steps[index];
  const ended = state !== "pending" && state !== "running";
  if (ended && event.type !== "node_start") return progress;

  const next = nextState(state, event, plan.get(id)?.at(-1));
  if (next === state) return progress;
  const steps = progress.steps.map((step, i) => (i === index ? { id, state: next } : step));
  return { ...progress, steps };
}

function nextState(state: StepState, event: NodeEvent, lastNodeId: string | undefined): StepState {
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

/** The progress feed of a run, from the pass compiled when it started and its stored trace. */
export function loadProgressFeed(
  run: Pick<ReviewRun, "id">,
): Effect.Effect<ProgressFeed, ReviewRunMissingError, ReviewRuns | TraceEvents | WorkspaceId> {
  return Effect.map(loadTrace(run), ({ compiled, trace }) => progressFeed(compiled, trace));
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
