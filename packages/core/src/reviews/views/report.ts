import { Effect, Result } from "effect";

import type { Artifact } from "#/flow/artifact.ts";
import { type CommittedMarks, committedMarks, marksCommit } from "#/reviews/outputs/marks.ts";
import type { ReviewRunMissingError, ReviewRuns } from "#/reviews/service.ts";
import type { CallEvent } from "#/reviews/steps/call.ts";
import { loadTrace } from "#/reviews/trace/load.ts";
import type { TraceEvents } from "#/reviews/trace/service.ts";
import type { TraceEvent } from "#/reviews/trace/types.ts";
import { groupTraceNodes, type TraceTotals } from "#/reviews/trace/view.ts";
import type { CompiledPass, ReviewRun } from "#/reviews/types.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { progressFeed, type StepState } from "./progress.ts";

export interface StepReport {
  readonly id: string;
  readonly state: StepState;
  /** Of a step placing marks: the marks of the first reply, then of each repair round. */
  readonly commits: readonly CommittedMarks[];
  /** Replies that did not fit the schema, with the error. */
  readonly invalidReplies: readonly Extract<CallEvent, { type: "invalid_reply" }>[];
  /** What the last node of the step wrote. */
  readonly outputs: readonly Artifact[];
}

export interface RunReport {
  /** In the order of the pass. */
  readonly steps: readonly StepReport[];
  readonly totals: TraceTotals;
}

export function runReport(compiled: CompiledPass, trace: readonly TraceEvent[]): RunReport {
  const kindOf = new Map(compiled.graph.nodes.map(({ id, kind }) => [id, kind]));
  const { nodes, totals } = groupTraceNodes(trace, kindOf);
  const steps = progressFeed(compiled, trace).progress.steps.map(({ id, state }) => {
    const nodeIds = compiled.plan.get(id) ?? [];
    const stepNodes = nodes.filter(({ nodeId }) => nodeIds.includes(nodeId));
    const last = stepNodes.find(({ nodeId }) => nodeId === nodeIds.at(-1));
    return {
      id,
      state,
      commits: stepNodes.flatMap(({ kind, status, artifacts = [] }) =>
        kind === marksCommit.kind && status === "completed"
          ? [Result.getOrThrow(committedMarks(artifacts))]
          : [],
      ),
      invalidReplies: stepNodes
        .flatMap((node) => node.events)
        .filter((event) => event.type === "invalid_reply"),
      outputs: last?.artifacts ?? [],
    };
  });
  return { steps, totals };
}

/** The report of a run, from its stored compiled pass and trace. */
export function loadRunReport(
  run: Pick<ReviewRun, "id">,
): Effect.Effect<RunReport, ReviewRunMissingError, ReviewRuns | TraceEvents | WorkspaceId> {
  return Effect.map(loadTrace(run), ({ compiled, trace }) => runReport(compiled, trace));
}
