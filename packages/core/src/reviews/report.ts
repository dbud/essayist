import { Effect } from "effect";

import type { Artifact } from "#/flow/artifact.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { type CommitEvent, markArtifacts } from "./outputs/marks.ts";
import type { CallEvent } from "./pipeline/steps/call.ts";
import { progressFeed, type UnitState } from "./progress.ts";
import type { ReviewRunMissingError, ReviewRuns } from "./service.ts";
import { loadTrace } from "./trace/load.ts";
import type { TraceEvents } from "./trace/service.ts";
import type { TraceEvent } from "./trace/types.ts";
import { groupTraceNodes, type TraceTotals } from "./trace/view.ts";
import type { ReviewPlan, ReviewRun } from "./types.ts";

export interface StepReport {
  readonly id: string;
  readonly state: UnitState;
  /** Placed and rejected marks: of the first reply, then of each repair round. */
  readonly commits: readonly CommitEvent[];
  /** Replies that did not fit the schema, with the error. */
  readonly invalidReplies: readonly Extract<CallEvent, { type: "repair" }>[];
  /** What the step wrote, apart from marks, which are in `commits`. */
  readonly outputs: readonly Artifact[];
}

export interface RunReport {
  /** In the order of the pass. */
  readonly steps: readonly StepReport[];
  readonly totals: TraceTotals;
}

const markTypes = new Set(Object.values(markArtifacts).map(({ type }) => type));

export function runReport(plan: ReviewPlan, trace: readonly TraceEvent[]): RunReport {
  const { nodes, totals } = groupTraceNodes(trace);
  const { units } = progressFeed(plan, trace).progress;
  const steps = units.map(({ id, state }) => {
    const nodeIds = plan.get(id) ?? [];
    const stepNodes = nodes.filter(({ nodeId }) => nodeIds.includes(nodeId));
    const events = stepNodes.flatMap((node) => node.events);
    const last = stepNodes.find(({ nodeId }) => nodeId === nodeIds.at(-1));
    return {
      id,
      state,
      commits: events.filter((event) => event.type === "commit"),
      invalidReplies: events.filter((event) => event.type === "repair"),
      outputs: (last?.artifacts ?? []).filter(({ type }) => !markTypes.has(type)),
    };
  });
  return { steps, totals };
}

/** The report of a run, from its stored plan and trace. */
export function loadRunReport(
  run: Pick<ReviewRun, "id">,
): Effect.Effect<RunReport, ReviewRunMissingError, ReviewRuns | TraceEvents | WorkspaceId> {
  return Effect.map(loadTrace(run), ({ plan, trace }) => runReport(plan, trace));
}
