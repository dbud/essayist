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

export const MarkProposal = Schema.Struct({
  selectedText: Schema.String.annotate({
    description: "The exact text span to mark, copied verbatim from the source text.",
  }),
  comment: Schema.String.annotate({
    description: "Concise, actionable comment attached to the mark.",
  }),
  label: Schema.String.annotate({
    description: "Which aspect this mark is about. Use the allowed labels.",
  }),
  lineHint: Schema.optionalKey(
    Schema.Int.annotate({
      description: "Line number of the span, when the text appears more than once.",
    }),
  ),
});
export type MarkProposal = typeof MarkProposal.Type;

export const PlacedMarkAttempt = Schema.Struct({
  ...MarkProposal.fields,
  marked: Schema.Literal(true),
  markId: Schema.String,
});
export type PlacedMarkAttempt = typeof PlacedMarkAttempt.Type;

export const FailedMarkAttempt = Schema.Struct({
  ...MarkProposal.fields,
  marked: Schema.Literal(false),
  error: Schema.String,
});
export type FailedMarkAttempt = typeof FailedMarkAttempt.Type;

/** A proposed mark with its outcome: the id of the placed mark, or why it was not placed. */
export const MarkAttempt = Schema.Union([PlacedMarkAttempt, FailedMarkAttempt]);
export type MarkAttempt = typeof MarkAttempt.Type;

export interface RunRef {
  readonly runId: string;
  readonly wsId: string;
}
