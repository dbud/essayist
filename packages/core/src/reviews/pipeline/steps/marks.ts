import { Array as Arr, Effect, Result, Schema } from "effect";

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

export const PlacedMark = Schema.Struct({ ...MarkProposal.fields, markId: Schema.String });
export type PlacedMark = typeof PlacedMark.Type;

export const RejectedMark = Schema.Struct({ ...MarkProposal.fields, reason: Schema.String });
export type RejectedMark = typeof RejectedMark.Type;

export const MarkProposals = Schema.Struct({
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

export const markArtifacts = {
  proposed: artifactType("marks.proposed", MarkProposals),
  placed: artifactType("marks", Schema.Array(PlacedMark)),
  rejected: artifactType("marks.rejected", Schema.Array(RejectedMark)),
};

export const CommitEvent = Schema.Struct({
  type: Schema.Literal("commit"),
  placed: Schema.Array(PlacedMark),
  rejected: Schema.Array(RejectedMark),
});
export type CommitEvent = typeof CommitEvent.Type;

/** The proposals in order, each placed or rejected with the reason for the repair round. */
export function placeMarks(
  proposals: readonly MarkProposal[],
  { pin, labels }: { readonly pin: ReviewPin; readonly labels: readonly string[] },
): Effect.Effect<
  { readonly placed: PlacedMark[]; readonly rejected: RejectedMark[] },
  FileMissingError,
  Marks | WorkspaceId
> {
  const reject = (proposal: MarkProposal, reason: string) =>
    Result.fail<RejectedMark>({ ...proposal, reason });
  return Effect.gen(function* () {
    const marks = yield* Marks;
    const outcomes = yield* Effect.forEach(proposals, (proposal) =>
      labels.includes(proposal.label)
        ? marks.mark({ ...pin, ...proposal }).pipe(
            Effect.map((mark) => Result.succeed<PlacedMark>({ ...proposal, markId: mark.id })),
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
    const [placed, rejected] = Arr.partition(outcomes, (outcome) => outcome);
    return { placed, rejected };
  });
}

/** Places the proposed marks of its input and writes the placed and the rejected ones, even when
 * there are none. Skips when the node before it proposed nothing. */
export const marksCommitStep = step<CommitEvent>()({
  config: commitConfig(MarksFields),
  run: ({ pin, fields }, { inputs, artifact, emit }) =>
    Effect.gen(function* () {
      const proposed = yield* inputs.of(markArtifacts.proposed);
      if (proposed.length === 0) return skip("nothing proposed");
      const { placed, rejected } = yield* placeMarks(
        proposed.flatMap(({ marks }) => marks),
        { pin, labels: fields.labels },
      );
      yield* emit({ type: "commit", placed, rejected });
      return [
        yield* artifact(markArtifacts.placed, placed),
        yield* artifact(markArtifacts.rejected, rejected),
      ];
    }),
});
