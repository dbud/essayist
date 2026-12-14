import { Schema, SchemaTransformation } from "effect";
import { Model } from "effect/schema";

import { FlowGraph } from "#/flow/graph.ts";

export const ReviewRunStatus = Schema.Literals(["running", "completed", "failed"]);

/** Output of the `result` step of the pass, with its type. */
export const RunResult = Schema.Struct({ type: Schema.String, data: Schema.Json });
export type RunResult = typeof RunResult.Type;
export type ReviewRunStatus = typeof ReviewRunStatus.Type;

/** A review pass run over a version of a file. A running run may hold a lease for its driver. */
export class ReviewRun extends Model.Class<ReviewRun>("ReviewRun")({
  id: Model.GeneratedByApp(Schema.String),
  fileId: Schema.String,
  versionId: Schema.String,
  reviewPassId: Schema.String,
  status: ReviewRunStatus,
  startedAt: Model.DateTimeInsert,
  completedAt: Model.FieldOption(Schema.DateTimeUtcFromString),
  error: Model.FieldOption(Schema.String),
  result: Model.FieldOption(Model.JsonFromString(RunResult)),
  leaseOwner: Model.FieldOption(Schema.String),
  heartbeatAt: Model.FieldOption(Schema.DateTimeUtcFromString),
}) {}

const PlanEntries = Schema.Array(Schema.Tuple([Schema.String, Schema.Array(Schema.String)]));
const PlanMap = Schema.ReadonlyMap(Schema.String, Schema.Array(Schema.String));

/** Node ids by step, in step order. A step ends with its last node. Stored as its entries. */
export const ReviewPlan = PlanEntries.pipe(
  Schema.decodeTo(
    PlanMap,
    SchemaTransformation.transform<typeof PlanMap.Type, typeof PlanEntries.Type>({
      decode: (entries) => new Map(entries),
      encode: (plan) => [...plan],
    }),
  ),
);
export type ReviewPlan = typeof ReviewPlan.Type;

/** The step of each node of `plan`. The nodes of the run inputs belong to no step. */
export function stepByNode(plan: ReviewPlan): ReadonlyMap<string, string> {
  return new Map(
    plan.entries().flatMap(([step, nodeIds]) => nodeIds.map((nodeId) => [nodeId, step] as const)),
  );
}

/** What a run runs, compiled from its pass when it starts. */
export const CompiledPass = Schema.Struct({
  graph: FlowGraph,
  plan: ReviewPlan,
  /** Step whose output finishes the run, and the type of that output. Without one, the run
   * completes with no result. */
  result: Schema.optionalKey(Schema.Struct({ step: Schema.String, type: Schema.String })),
});
export type CompiledPass = typeof CompiledPass.Type;

/** For runs settled where they are created, never driven. */
export const NOTHING_TO_RUN: CompiledPass = { graph: { nodes: [] }, plan: new Map() };

export interface RunRef {
  readonly runId: string;
  readonly wsId: string;
}
