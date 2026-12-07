import { Schema } from "effect";

import { artifactType } from "#/flow/artifact.ts";
import {
  FailedMarkAttempt,
  MarkAttempt,
  MarkProposal,
  PlacedMarkAttempt,
} from "#/reviews/types.ts";

import { CallEvent } from "./steps/call.ts";

export const ReviewNodeEvent = Schema.Union([
  ...CallEvent.members,
  Schema.Struct({ type: Schema.Literal("applied"), attempts: Schema.Array(MarkAttempt) }),
]);
export type ReviewNodeEvent = typeof ReviewNodeEvent.Type;

export const Summary = Schema.Struct({
  summary: Schema.String.annotate({
    description: "Review summary for the writer, grounded in the provided marks.",
  }),
});
export type Summary = typeof Summary.Type;

export const ProposedMarks = Schema.Struct({
  marks: Schema.Array(MarkProposal).annotate({
    examples: [
      [
        {
          selectedText: "the exact span from the essay",
          comment: "what is wrong with it",
          label: "grammar",
        },
      ],
    ],
  }),
});

export const content = artifactType("content", Schema.String);
export const markProposals = artifactType("mark.proposals", ProposedMarks);
export const markPlaced = artifactType("mark.placed", Schema.Array(PlacedMarkAttempt));
export const markFailed = artifactType("mark.failed", Schema.Array(FailedMarkAttempt));
export const summary = artifactType("summary", Summary);
