import { Schema } from "effect";

import { artifactType } from "#/flow/artifact.ts";
import { ModelCallRecord } from "#/model/service.ts";
import { FailedMarkAttempt, MarkAttempt, PlacedMarkAttempt } from "#/reviews/types.ts";

export const MarkProposalSchema = Schema.Struct({
  selectedText: Schema.String.annotate({
    description: "The exact text span to mark, copied verbatim from the source text.",
    examples: ["the second sentence of paragraph three, exactly as written"],
  }),
  comment: Schema.String.annotate({
    description: "Concise, actionable comment attached to the mark.",
    examples: ["This restates the thesis instead of advancing it."],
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

export type MarkProposal = Schema.Schema.Type<typeof MarkProposalSchema>;

export const ReviewNodeEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("prompt"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("reasoning"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("output"), output: Schema.Json }),
  Schema.Struct({ type: Schema.Literal("repair"), raw: Schema.String, error: Schema.String }),
  Schema.Struct({ type: Schema.Literal("retry"), attempt: Schema.Int, error: Schema.String }),
  Schema.Struct({ type: Schema.Literal("model_call"), call: ModelCallRecord }),
  Schema.Struct({
    type: Schema.Literal("applied"),
    attempts: Schema.mutable(Schema.Array(MarkAttempt)),
  }),
]);
export type ReviewNodeEvent = Schema.Schema.Type<typeof ReviewNodeEvent>;

export const SummarySchema = Schema.Struct({
  summary: Schema.String.annotate({
    description: "Review summary for the writer, grounded in the provided marks.",
  }),
});
export type Summary = typeof SummarySchema.Type;

export const content = artifactType("content", Schema.String);
export const markProposals = artifactType("mark.proposals", Schema.Array(MarkProposalSchema));
export const markPlaced = artifactType("mark.placed", Schema.Array(PlacedMarkAttempt));
export const markFailed = artifactType("mark.failed", Schema.Array(FailedMarkAttempt));
export const summary = artifactType("summary", SummarySchema);
