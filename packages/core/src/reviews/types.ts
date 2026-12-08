import { Schema, SchemaTransformation } from "effect";
import { Model } from "effect/schema";

import { FlowGraph } from "#/flow/graph.ts";

export const ReviewRunStatus = Schema.Literals(["running", "completed", "failed"]);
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
  summary: Model.FieldOption(Schema.String),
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

/** What a run runs, compiled from its pass when it starts. */
export const CompiledPass = Schema.Struct({ graph: FlowGraph, plan: ReviewPlan });
export type CompiledPass = typeof CompiledPass.Type;

/** For runs settled where they are created, never driven. */
export const NOTHING_TO_RUN: CompiledPass = { graph: { nodes: [] }, plan: new Map() };

export interface RunRef {
  readonly runId: string;
  readonly wsId: string;
}
