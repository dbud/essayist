import { partition } from "@std/collections";
import { Effect, Schema } from "effect";

import type { FileMissingError } from "#/files/types.ts";
import { artifactType } from "#/flow/artifact.ts";
import { step } from "#/flow/step.ts";
import { Marks } from "#/marks/service.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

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

export const markProposals = artifactType("mark.proposals", ProposedMarks);
export const markPlaced = artifactType("mark.placed", Schema.Array(PlacedMark));
export const markRejected = artifactType("mark.rejected", Schema.Array(RejectedMark));

export const AppliedEvent = Schema.Struct({
  type: Schema.Literal("applied"),
  attempts: Schema.Array(MarkAttempt),
});
export type AppliedEvent = typeof AppliedEvent.Type;

/** The version an apply node marks, the run that owns the marks, and the categories of the pass. */
export const MarkContext = Schema.Struct({
  fileId: Schema.String,
  versionId: Schema.String,
  runId: Schema.String,
  /** A proposal names its category by label; any label goes when there are none. */
  categories: Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
});
export type MarkContext = typeof MarkContext.Type;

/** An attempt per proposal; a rejected one carries the reason for the repair round. */
export function applyProposedMarks(
  proposals: readonly MarkProposal[],
  { fileId, versionId, runId, categories }: MarkContext,
): Effect.Effect<MarkAttempt[], FileMissingError, Marks | WorkspaceId> {
  return Effect.gen(function* () {
    const marks = yield* Marks;
    const attempts: MarkAttempt[] = [];
    for (const proposal of proposals) {
      const category = categories.find(({ label }) => label === proposal.label);
      if (categories.length > 0 && category === undefined) {
        const allowed = categories.map(({ label }) => label).join(", ");
        attempts.push({
          ...proposal,
          status: "rejected",
          reason: `label "${proposal.label}" is not allowed; use one of: ${allowed}`,
        });
        continue;
      }
      const attempt = yield* marks
        .mark({
          fileId,
          versionId,
          runId,
          selectedText: proposal.selectedText,
          comment: proposal.comment,
          categoryId: category?.id,
          lineHint: proposal.lineHint,
        })
        .pipe(
          Effect.map((mark): MarkAttempt => ({ ...proposal, status: "placed", markId: mark.id })),
          Effect.catchTag("MarkTextNotFoundError", (error) =>
            Effect.succeed<MarkAttempt>({ ...proposal, status: "rejected", reason: error.message }),
          ),
        );
      attempts.push(attempt);
    }
    return attempts;
  });
}

export const markApplyStep = step<AppliedEvent>()({
  config: MarkContext,
  run: (context, { inputs, artifact, emit }) =>
    Effect.gen(function* () {
      const proposals = (yield* inputs.of(markProposals)).flatMap(({ marks }) => marks);
      const attempts = yield* applyProposedMarks(proposals, context);
      yield* emit({ type: "applied", attempts });
      const [placed, rejected] = partition(
        attempts,
        (attempt): attempt is PlacedMark => attempt.status === "placed",
      );
      return [
        yield* artifact(markPlaced, placed),
        ...(rejected.length > 0 ? [yield* artifact(markRejected, rejected)] : []),
      ];
    }),
});
