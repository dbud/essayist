import type { Artifact } from "#/flow/artifact.ts";
import type { NodeRun } from "#/flow/runner.ts";
import type { CallEvent } from "#/reviews/pipeline/steps/call.ts";

import type { TraceEvent } from "./types.ts";

/** The events and lifecycle of a single node. */
export interface TraceNodeView {
  nodeId: string;
  kind?: string;
  /** Absent on a blocked node, which never started. */
  startedAt?: number;
  completedAt?: number;
  status?: NodeRun["status"];
  error?: string;
  reason?: string;
  artifacts?: readonly Artifact[];
  events: CallEvent[];
}

/** Summed over the usage of every model call. */
export interface TraceTotals {
  inputTokens: number;
  outputTokens: number;
  cost: number;
  /** Model calls seen; a call that reports no usage still counts. */
  modelCalls: number;
}

/** A trace folded into a section per node, for rendering. */
export interface TraceView {
  /** First-start order. A node started again after its node_end gets a new section, and a node
   * started again without a node_end keeps its section. */
  nodes: TraceNodeView[];
  totals: TraceTotals;
}

/**
 * Folds a trace into a section per node, in seq order. Each event goes to the latest section of its
 * node. A node_end without a node_start still opens a section, so a blocked node is visible.
 */
export function groupTraceNodes(
  trace: readonly TraceEvent[],
  kindOf?: ReadonlyMap<string, string>,
): TraceView {
  const nodes: TraceNodeView[] = [];
  const latest = new Map<string, TraceNodeView>();
  const totals: TraceTotals = { inputTokens: 0, outputTokens: 0, cost: 0, modelCalls: 0 };

  const open = (nodeId: string, at: number): TraceNodeView => {
    const view: TraceNodeView = { nodeId, kind: kindOf?.get(nodeId), startedAt: at, events: [] };
    nodes.push(view);
    latest.set(nodeId, view);
    return view;
  };
  const sectionOf = (nodeId: string, at: number) => latest.get(nodeId) ?? open(nodeId, at);

  for (const event of trace) {
    switch (event.type) {
      case "node_start": {
        const current = latest.get(event.nodeId);
        if (current === undefined || current.status !== undefined) open(event.nodeId, event.at);
        break;
      }
      case "node_end":
        applyRun(sectionOf(event.nodeId, event.at), event.run);
        break;
      case "custom": {
        sectionOf(event.nodeId, event.at).events.push(event.event);
        if (event.event.type !== "model_call") break;
        totals.modelCalls += 1;
        const { usage } = event.event.call;
        if (usage === undefined) break;
        totals.inputTokens += usage.inputTokens;
        totals.outputTokens += usage.outputTokens;
        totals.cost += usage.cost ?? 0;
        break;
      }
    }
  }
  return { nodes, totals };
}

function applyRun(view: TraceNodeView, run: NodeRun): void {
  view.status = run.status;
  if (run.status === "blocked") {
    // A blocked node never ran, so it has no start time of its own.
    view.startedAt = undefined;
    view.reason = run.reason;
    return;
  }
  view.startedAt = run.startedAt;
  view.completedAt = run.completedAt;
  if (run.status === "completed") view.artifacts = run.artifacts;
  if (run.status === "failed") view.error = run.error;
  if (run.status === "skipped") view.reason = run.reason;
}
