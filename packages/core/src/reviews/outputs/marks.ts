import { Array as Arr, Effect, Option, Result, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { type Artifact, artifactType } from "#/flow/artifact.ts";
import { type InputCountError, type InputError, inputsOf } from "#/flow/inputs.ts";
import { skip, step } from "#/flow/step.ts";
import { anchorText } from "#/marks/anchor.ts";
import { Marks } from "#/marks/service.ts";
import type { Mark } from "#/marks/types.ts";
import { constant } from "#/reviews/bindings.ts";
import { ReviewPin } from "#/reviews/pin.ts";
import { numberLines, offsetToLine } from "#/text/lines.ts";
import { TokenizedText } from "#/text/tokenized.ts";

import { commitKind, outputType } from "./types.ts";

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
  line: Schema.optionalKey(
    Schema.Int.annotate({
      description: "Line number of the span, when the text appears more than once.",
      "x-stub": "line",
    }),
  ),
});
export type MarkProposal = typeof MarkProposal.Type;

/** A proposal placed on the version, on the line where it was found. */
export const PlacedMark = Schema.Struct({ ...MarkProposal.fields, line: Schema.Int });
export type PlacedMark = typeof PlacedMark.Type;

/** A saved mark with its line in `content`, the text of the version it was placed on. */
export function placedMark(
  { selectedText, comment, label, offset }: Mark,
  content: string,
): PlacedMark {
  return { selectedText, comment, label, line: offsetToLine(content, offset) };
}

export const RejectedMark = Schema.Struct({
  ...MarkProposal.fields,
  reason: Schema.String,
  /** Numbered lines of the version around `line`, when the text was not found. */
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
  placed: artifactType("marks", Schema.Array(PlacedMark)),
  rejected: artifactType("marks.rejected", Schema.Array(RejectedMark)),
};

/** Kind of the node that places the marks of a reply. */
export const MARKS_COMMIT = commitKind("marks");

/** The marks a commit node placed and rejected. */
export interface MarksCommit {
  readonly placed: readonly PlacedMark[];
  readonly rejected: readonly RejectedMark[];
}

/** What a commit node that completed wrote, from its artifacts. */
export function marksCommit(
  artifacts: readonly Artifact[],
): Result.Result<MarksCommit, InputError | InputCountError> {
  const written = inputsOf(artifacts);
  return Result.all({
    placed: written.one(markArtifacts.placed),
    rejected: written.one(markArtifacts.rejected),
  });
}

/** Lines on each side of `line` in the context of a rejected mark. */
const CONTEXT_LINES = 5;

type Outcome = Result.Result<PlacedMark, RejectedMark>;

/** The proposals in order, each placed or rejected with the reason for the repair round. */
export const placeMarks = Effect.fn("placeMarks")(function* (
  proposals: readonly MarkProposal[],
  labels: readonly string[],
) {
  const marks = yield* Marks;
  const { runId, fileId, versionId } = yield* ReviewPin;
  const { content } = yield* Files.use((files) => files.read(fileId, versionId));
  const text = new TokenizedText(content);

  const place = (proposal: MarkProposal): Effect.Effect<Outcome> =>
    Effect.gen(function* () {
      if (!labels.includes(proposal.label)) return Result.fail(labelNotAllowed(proposal, labels));
      const anchor = anchorText(text, proposal);
      if (Option.isNone(anchor)) return Result.fail(textNotFound(proposal, content));
      const { label, comment } = proposal;
      const mark = yield* marks.save({ ...anchor.value, runId, label, comment });
      return Result.succeed(placedMark(mark, content));
    });

  const outcomes = yield* Effect.forEach(proposals, place);
  const [placed, rejected] = Arr.partition(outcomes, (outcome) => outcome);
  return { placed, rejected };
});

function labelNotAllowed(proposal: MarkProposal, labels: readonly string[]): RejectedMark {
  const reason = `label "${proposal.label}" is not allowed; use one of: ${labels.join(", ")}`;
  return { ...proposal, reason };
}

/** The rejection of a text that is not in the version, with the numbered lines around `line` when
 * the proposal has one. */
function textNotFound(proposal: MarkProposal, content: string): RejectedMark {
  const rejected = { ...proposal, reason: "selected text not found" };
  const { line } = proposal;
  if (line === undefined) return rejected;
  const range = { from: line - CONTEXT_LINES, to: line + CONTEXT_LINES };
  return { ...rejected, context: numberLines(content, range) };
}

/** Places the proposed marks of its input and writes the placed and the rejected ones, even when
 * there are none. Skips when the node before it proposed nothing. */
export const marksCommitStep = step()({
  config: MarksFields,
  run: Effect.fn("marksCommitStep")(function* ({ labels }, { inputs, artifact }) {
    const proposed = yield* Effect.fromResult(inputs.of(markArtifacts.proposed));
    if (proposed.length === 0) return skip("nothing proposed");
    const { placed, rejected } = yield* placeMarks(
      proposed.flatMap(({ marks }) => marks),
      labels,
    );
    return [
      yield* artifact(markArtifacts.placed, placed),
      yield* artifact(markArtifacts.rejected, rejected),
    ];
  }),
});

export const marksOutput = outputType<MarksFields>({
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
