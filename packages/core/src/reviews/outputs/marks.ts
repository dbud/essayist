import { Array as Arr, Effect, Option, Result, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { type Artifact, artifactType } from "#/flow/artifact.ts";
import {
  type ArtifactCountError,
  type ArtifactDecodeError,
  artifactsOf,
} from "#/flow/artifacts.ts";
import { Marks } from "#/marks/service.ts";
import type { Mark } from "#/marks/types.ts";
import { ReviewPin } from "#/reviews/drive/pin.ts";
import { constant } from "#/reviews/pass/bindings.ts";
import { anchorText } from "#/text/anchor.ts";
import { IndexedText } from "#/text/indexed.ts";

import { commit } from "./commit.ts";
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
  line: Schema.optionalKey(
    Schema.Int.annotate({
      description: "Line number of the span, when the text appears more than once.",
      "x-stub": "line",
    }),
  ),
});
export type MarkProposal = typeof MarkProposal.Type;

/** A proposal placed on the version, with its line in the version. */
export const PlacedMark = Schema.Struct({ ...MarkProposal.fields, line: Schema.Int });
export type PlacedMark = typeof PlacedMark.Type;

/** A saved mark with its line in `text`, the text of its version. */
export function placedMark(
  { selectedText, comment, label, offset }: Mark,
  text: IndexedText,
): PlacedMark {
  return { selectedText, comment, label, line: text.lines.lineAt(offset) };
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

/** The placed and the rejected marks of a commit node. */
export interface CommittedMarks {
  readonly placed: readonly PlacedMark[];
  readonly rejected: readonly RejectedMark[];
}

/** The marks of a completed commit node, from its artifacts. */
export function committedMarks(
  artifacts: readonly Artifact[],
): Result.Result<CommittedMarks, ArtifactDecodeError | ArtifactCountError> {
  const written = artifactsOf(artifacts);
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
  const text = new IndexedText(content);

  const place = (proposal: MarkProposal): Effect.Effect<Outcome> =>
    Effect.gen(function* () {
      if (!labels.includes(proposal.label)) return Result.fail(labelNotAllowed(proposal, labels));
      if (proposal.selectedText.trim() === "") {
        return Result.fail({ ...proposal, reason: "selected text is empty" });
      }
      const anchor = anchorText(text, proposal);
      if (Option.isNone(anchor)) return Result.fail(textNotFound(proposal, text));
      const { label, comment } = proposal;
      const mark = yield* marks.save({ ...anchor.value, runId, label, comment });
      return Result.succeed(placedMark(mark, text));
    });

  const outcomes = yield* Effect.forEach(proposals, place);
  const [placed, rejected] = Arr.partition(outcomes, (outcome) => outcome);
  return { placed, rejected };
});

function labelNotAllowed(proposal: MarkProposal, labels: readonly string[]): RejectedMark {
  const reason = `label "${proposal.label}" is not allowed; use one of: ${labels.join(", ")}`;
  return { ...proposal, reason };
}

/**
 * The rejection of a text missing from the version, with the numbered lines around `line`, when
 * given.
 */
function textNotFound(proposal: MarkProposal, text: IndexedText): RejectedMark {
  const rejected = { ...proposal, reason: "selected text not found" };
  const { line } = proposal;
  if (line === undefined) return rejected;
  const range = { from: line - CONTEXT_LINES, to: line + CONTEXT_LINES };
  return { ...rejected, context: text.lines.numbered(range) };
}

/** Places the proposed marks and accepts the placed ones. */
export const marksCommit = commit(
  {
    kind: "marks.commit",
    config: MarksFields,
    proposed: markArtifacts.proposed,
    accepted: markArtifacts.placed,
    rejected: markArtifacts.rejected,
  },
  (proposals, { labels }) =>
    placeMarks(
      proposals.flatMap(({ marks }) => marks),
      labels,
    ).pipe(Effect.map(({ placed, rejected }) => ({ accepted: placed, rejected }))),
);

export const marksOutput = outputType<MarksFields>()({
  commit: marksCommit,
  check: ({ labels }, pass) => {
    const unknown = labels.filter((label) => !Object.hasOwn(pass.labels, label));
    return unknown.length > 0 ? [`unknown labels: ${unknown.join(", ")}`] : [];
  },
  bindings: ({ labels }, pass) => ({
    labels: constant(labels.map((label) => `- ${label}: ${pass.labels[label] ?? ""}`).join("\n")),
  }),
});
