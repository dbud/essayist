import { Schema } from "effect";
import { Model } from "effect/schema";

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

export interface RunRef {
  readonly runId: string;
  readonly wsId: string;
}
