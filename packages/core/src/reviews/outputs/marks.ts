import { Array as Arr, Effect, Result, Schema } from "effect";

import { Files } from "#/files/service.ts";
import type { FileMissingError } from "#/files/types.ts";
import { artifactType } from "#/flow/artifact.ts";
import { skip, step } from "#/flow/step.ts";
import { Marks } from "#/marks/service.ts";
import { constant } from "#/reviews/bindings.ts";
import { ReviewPin } from "#/reviews/pin.ts";
import { numberLines } from "#/text/lines.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { outputType } from "./types.ts";

export const MarkProposal = Schema.Struct({
  selectedText: Schema.String.annotate({
    description: "The exact text span to mark, copied verbatim from the source text.",
    "x-stub": "quote",
  }),
  comment: Schema.String.annotate({
    description: "Concise, actionable comment attached to the mark.",
    "x-stub": "comment",
  }),
  label: Schema.String.annotate({
    description: "Which aspect this mark is about. Use the allowed labels.",
    "x-stub": "label",
  }),
  lineHint: Schema.optionalKey(
    Schema.Int.annotate({
      description: "Line number of the span, when the text appears more than once.",
      "x-stub": "line",
    }),
  ),
});
export type MarkProposal = typeof MarkProposal.Type;

export const PlacedMark = Schema.Struct({ ...MarkProposal.fields, markId: Schema.String });
export type PlacedMark = typeof PlacedMark.Type;

export const RejectedMark = Schema.Struct({
  ...MarkProposal.fields,
  reason: Schema.String,
  /** Numbered lines of the version around `lineHint`, when the text was not found. */
  context: Schema.optionalKey(Schema.String),
});
export type RejectedMark = typeof RejectedMark.Type;

export const MarkProposals = Schema.Struct({
  marks: Schema.Array(MarkProposal).annotate({
    examples: [
      [
        {
          selectedText: "the exact span from the essay",
          comment: "what is wrong with it",
          label: "one of the allowed labels",
        },
      ],
    ],
  }),
});

export const MarksFields = Schema.Struct({ labels: Schema.NonEmptyArray(Schema.String) });
export type MarksFields = typeof MarksFields.Type;

export const markArtifacts = {
  proposed: artifactType("marks.proposed", MarkProposals),
  /** Without the ids of the marks, since prompts show artifacts as they are. */
  placed: artifactType("marks", Schema.Array(MarkProposal)),
  rejected: artifactType("marks.rejected", Schema.Array(RejectedMark)),
};

export const CommitEvent = Schema.Struct({
  type: Schema.Literal("commit"),
  placed: Schema.Array(PlacedMark),
  rejected: Schema.Array(RejectedMark),
});
export type CommitEvent = typeof CommitEvent.Type;

/** Lines on each side of the hint in the context of a rejected mark. */
const CONTEXT_LINES = 5;

interface MarkOutcomes {
  readonly placed: PlacedMark[];
  readonly rejected: RejectedMark[];
}

type Outcome = Result.Result<PlacedMark, RejectedMark>;

/** The proposals in order, each placed or rejected with the reason for the repair round. */
export function placeMarks(
  proposals: readonly MarkProposal[],
  labels: readonly string[],
): Effect.Effect<MarkOutcomes, FileMissingError, Files | Marks | ReviewPin | WorkspaceId> {
  return Effect.gen(function* () {
    const marks = yield* Marks;
    const pin = yield* ReviewPin;
    const readVersion = yield* Effect.cached(
      Files.use((files) => files.read(pin.fileId, pin.versionId)),
    );

    const place = (proposal: MarkProposal) =>
      marks.mark({ ...pin, ...proposal }).pipe(
        Effect.map((mark): Outcome => Result.succeed({ ...proposal, markId: mark.id })),
        Effect.catchTag("MarkTextNotFoundError", (error) => {
          const rejected: RejectedMark = { ...proposal, reason: error.message };
          if (proposal.lineHint === undefined) {
            return Effect.succeed<Outcome>(Result.fail(rejected));
          }
          return contextAround(readVersion, proposal.lineHint).pipe(
            Effect.map((context): Outcome => Result.fail({ ...rejected, context })),
          );
        }),
      );

    const outcomes = yield* Effect.forEach(proposals, (proposal) =>
      labels.includes(proposal.label)
        ? place(proposal)
        : Effect.succeed<Outcome>(Result.fail(labelNotAllowed(proposal, labels))),
    );
    const [placed, rejected] = Arr.partition(outcomes, (outcome) => outcome);
    return { placed, rejected };
  });
}

function labelNotAllowed(proposal: MarkProposal, labels: readonly string[]): RejectedMark {
  const reason = `label "${proposal.label}" is not allowed; use one of: ${labels.join(", ")}`;
  return { ...proposal, reason };
}

/** Numbered lines of the version around `line`. */
function contextAround<E, R>(
  readVersion: Effect.Effect<{ readonly content: string }, E, R>,
  line: number,
): Effect.Effect<string, E, R> {
  return readVersion.pipe(
    Effect.map(({ content }) =>
      numberLines(content, { from: line - CONTEXT_LINES, to: line + CONTEXT_LINES }),
    ),
  );
}

/** Places the proposed marks of its input and writes the placed and the rejected ones, even when
 * there are none. Skips when the node before it proposed nothing. */
export const marksCommitStep = step<CommitEvent>()({
  config: MarksFields,
  run: ({ labels }, { inputs, artifact, emit }) =>
    Effect.gen(function* () {
      const proposed = yield* inputs.of(markArtifacts.proposed);
      if (proposed.length === 0) return skip("nothing proposed");
      const { placed, rejected } = yield* placeMarks(
        proposed.flatMap(({ marks }) => marks),
        labels,
      );
      yield* emit({ type: "commit", placed, rejected });
      return [
        yield* artifact(markArtifacts.placed, placed),
        yield* artifact(markArtifacts.rejected, rejected),
      ];
    }),
});

export const marksOutput = outputType<MarksFields>()({
  schema: MarkProposals,
  commit: marksCommitStep,
  check: ({ labels }, pass) => {
    const unknown = labels.filter((label) => !Object.hasOwn(pass.labels, label));
    return unknown.length > 0 ? [`unknown labels: ${unknown.join(", ")}`] : [];
  },
  bindings: ({ labels }, pass) => ({
    labels: constant(labels.map((label) => `- ${label}: ${pass.labels[label] ?? ""}`).join("\n")),
  }),
});
