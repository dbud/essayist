import { partition } from "@std/collections";
import { Effect, Schema } from "effect";

import type { FileMissingError } from "#/files/types.ts";
import { artifactType } from "#/flow/artifact.ts";
import { skip, step } from "#/flow/step.ts";
import { Marks } from "#/marks/service.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { commitConfig } from "./commit.ts";
import type { ReviewPin } from "./source.ts";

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

export const PlacedMark = Schema.Struct({
  ...MarkProposal.fields,
  status: Schema.Literal("placed"),
  markId: Schema.String,
});
export type PlacedMark = typeof PlacedMark.Type;

export const RejectedMark = Schema.Struct({
  ...MarkProposal.fields,
  status: Schema.Literal("rejected"),
  reason: Schema.String,
});
export type RejectedMark = typeof RejectedMark.Type;

/** A proposal with its outcome. */
export const MarkAttempt = Schema.Union([PlacedMark, RejectedMark]);
export type MarkAttempt = typeof MarkAttempt.Type;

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

export const MarksFields = Schema.Struct({ labels: Schema.NonEmptyArray(Schema.String) });

export const markProposals = artifactType("marks.proposed", ProposedMarks);
export const markPlaced = artifactType("marks", Schema.Array(PlacedMark));
export const markRejected = artifactType("marks.rejected", Schema.Array(RejectedMark));

export const AppliedEvent = Schema.Struct({
  type: Schema.Literal("applied"),
  attempts: Schema.Array(MarkAttempt),
});
export type AppliedEvent = typeof AppliedEvent.Type;

/** An attempt per proposal, in order; a rejected one carries the reason for the repair round. */
export function applyProposedMarks(
  proposals: readonly MarkProposal[],
  { pin, labels }: { readonly pin: ReviewPin; readonly labels: readonly string[] },
): Effect.Effect<MarkAttempt[], FileMissingError, Marks | WorkspaceId> {
  const reject = (proposal: MarkProposal, reason: string): MarkAttempt => ({
    ...proposal,
    status: "rejected",
    reason,
  });
  return Effect.gen(function* () {
    const marks = yield* Marks;
    return yield* Effect.forEach(proposals, (proposal) =>
      labels.includes(proposal.label)
        ? marks.mark({ ...pin, ...proposal }).pipe(
            Effect.map((mark): MarkAttempt => ({ ...proposal, status: "placed", markId: mark.id })),
            Effect.catchTag("MarkTextNotFoundError", (error) =>
              Effect.succeed(reject(proposal, error.message)),
            ),
          )
        : Effect.succeed(
            reject(
              proposal,
              `label "${proposal.label}" is not allowed; use one of: ${labels.join(", ")}`,
            ),
          ),
    );
  });
}

/** Places the proposed marks of its input and writes the placed and the rejected ones, even when
 * there are none. Skips when the node before it proposed nothing. */
export const marksCommitStep = step<AppliedEvent>()({
  config: commitConfig(MarksFields),
  run: ({ pin, fields }, { inputs, artifact, emit }) =>
    Effect.gen(function* () {
      const proposed = yield* inputs.of(markProposals);
      if (proposed.length === 0) return skip("nothing proposed");
      const attempts = yield* applyProposedMarks(
        proposed.flatMap(({ marks }) => marks),
        { pin, labels: fields.labels },
      );
      yield* emit({ type: "applied", attempts });
      const [placed, rejected] = partition(
        attempts,
        (attempt): attempt is PlacedMark => attempt.status === "placed",
      );
      return [yield* artifact(markPlaced, placed), yield* artifact(markRejected, rejected)];
    }),
});
