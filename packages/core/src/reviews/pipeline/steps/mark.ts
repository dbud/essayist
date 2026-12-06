import { partition } from "@std/collections";
import { Effect, Schema } from "effect";

import { ResolvedReviewUnit } from "#/config/types.ts";
import type { FileMissingError } from "#/files/types.ts";
import { step } from "#/flow/step.ts";
import { Marks } from "#/marks/service.ts";
import { callStructured } from "#/reviews/pipeline/steps/call.ts";
import {
  type MarkProposal,
  MarkProposalSchema,
  type ReviewStepTypes,
} from "#/reviews/pipeline/vocabulary.ts";
import type { MarkAttempt, PlacedMarkAttempt } from "#/reviews/types.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { composeCallInput, composeRepairInput } from "./input.ts";

export const ProposedMarksSchema = Schema.Struct({
  marks: Schema.Array(MarkProposalSchema).annotate({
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

/** The version an apply node marks, the run that owns the marks, and the categories of the pass. */
export const MarkContext = Schema.Struct({
  fileId: Schema.String,
  versionId: Schema.String,
  runId: Schema.String,
  /** A proposal names its category by label; any label goes when there are none. */
  categories: Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
});
export type MarkContext = typeof MarkContext.Type;

/** Apply proposals as marks, one attempt per proposal. Every attempt is reported, a failed one
 * with its reason for the repair round. */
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
          marked: false,
          error: `label "${proposal.label}" is not allowed; use one of: ${allowed}`,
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
          Effect.map((mark): MarkAttempt => ({ ...proposal, marked: true, markId: mark.id })),
          Effect.catchTag("MarkTextNotFoundError", (error) =>
            Effect.succeed<MarkAttempt>({ ...proposal, marked: false, error: error.message }),
          ),
        );
      attempts.push(attempt);
    }
    return attempts;
  });
}

export const markApplyStep = step<ReviewStepTypes>()({
  payload: MarkContext,
  execute: (context, { inputs, artifact, emit }) =>
    Effect.gen(function* () {
      const attempts = yield* applyProposedMarks(inputs.of("mark.proposals").flat(), context);
      yield* emit({ type: "applied", attempts });
      const [placed, failed] = partition(
        attempts,
        (attempt): attempt is PlacedMarkAttempt => attempt.marked,
      );
      return [
        artifact("mark.placed", placed),
        ...(failed.length > 0 ? [artifact("mark.failed", failed)] : []),
      ];
    }),
});

export const markProposeStep = step<ReviewStepTypes>()({
  payload: ResolvedReviewUnit,
  execute: ({ prompts, pool }, { inputs, artifact, emit, artifactDef }) =>
    Effect.gen(function* () {
      const result = yield* callStructured({
        onEvent: emit,
        input: composeCallInput(prompts, inputs, artifactDef),
        models: pool.models,
        schema: ProposedMarksSchema,
        includeExample: true,
      });
      return [artifact("mark.proposals", result.marks)];
    }),
});

/** Re-proposes corrected marks for the failed attempts delivered through
 * its gate. */
export const markRepairStep = step<ReviewStepTypes>()({
  payload: ResolvedReviewUnit,
  execute: ({ prompts, pool }, { inputs, artifact, emit }) =>
    Effect.gen(function* () {
      const failed = inputs.of("mark.failed").flat();
      if (failed.length === 0) {
        // Activated by its gate with nothing to repair; stays idle.
        return [];
      }
      const result = yield* callStructured({
        onEvent: emit,
        input: composeRepairInput(prompts, inputs),
        models: pool.models,
        schema: ProposedMarksSchema,
        includeExample: true,
      });
      return [artifact("mark.proposals", result.marks)];
    }),
});
