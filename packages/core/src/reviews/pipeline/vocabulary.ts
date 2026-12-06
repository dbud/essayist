import { Schema } from "effect";

import { artifactType } from "#/flow/artifact.ts";
import type { ArtifactsOf } from "#/flow/registry.ts";
import { ModelCallRecord } from "#/model/service.ts";
import { FailedMarkAttempt, MarkAttempt, PlacedMarkAttempt } from "#/reviews/types.ts";
import { joinBlocks, joinLines, listOf, section } from "#/text/markdown.ts";

// Separate from registry.ts: steps are typed against this vocabulary, and registry.ts builds the
// registry from the steps.

export const AnalysisSchema = Schema.Struct({
  thesis: Schema.optionalKey(
    Schema.String.annotate({
      description: "The argument the essay makes, in one or two sentences.",
    }),
  ),
  audience: Schema.optionalKey(
    Schema.String.annotate({
      description: "Who the essay is written for, and what it assumes they know.",
    }),
  ),
  claims: Schema.Array(Schema.String).annotate({
    description: "The essay's main assertions, in the order it makes them.",
  }),
  outline: Schema.Array(
    Schema.Struct({
      first_line: Schema.Int.annotate({
        description: "Line number where the section starts.",
      }),
      last_line: Schema.Int.annotate({
        description:
          "Line number where the section ends, before the next begins. The last section ends on the essay's final line.",
      }),
      gist: Schema.String.annotate({
        description: "One sentence on what the section does.",
      }),
    }),
  ).annotate({
    description: "The essay's sections, in order.",
  }),
  strengths: Schema.Array(Schema.String).annotate({
    description: "What the essay does well, with a reference to where.",
  }),
  risks: Schema.Array(Schema.String).annotate({
    description: "Where a skeptical reader may push back, and why.",
  }),
}).annotate({
  examples: [
    {
      thesis: "A first draft is raw material, not a finished essay.",
      claims: ["The draft's value is that it can be honest."],
      outline: [{ first_line: 3, last_line: 11, gist: "Drafts are raw material." }],
      strengths: ["The opening metaphor carries the whole argument."],
      risks: ["The ending restates the opening rather than closing it."],
    },
  ],
});

export type Analysis = Schema.Schema.Type<typeof AnalysisSchema>;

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

export const reviewArtifacts = {
  content: artifactType(Schema.String, renderContent),
  analysis: artifactType(AnalysisSchema, renderAnalysis),
  "mark.proposals": artifactType(Schema.Array(MarkProposalSchema), renderProposedMarks),
  "mark.placed": artifactType(Schema.mutable(Schema.Array(PlacedMarkAttempt)), renderPlacedMarks),
  "mark.failed": artifactType(Schema.mutable(Schema.Array(FailedMarkAttempt)), renderFailedMarks),
  summary: artifactType(SummarySchema, renderSummary),
};

export interface ReviewStepTypes {
  artifacts: ArtifactsOf<typeof reviewArtifacts>;
  events: ReviewNodeEvent;
}

function renderContent(data: string): string {
  return joinBlocks(section("Essay (numbered lines)"), data);
}

function renderSummary({ summary }: Summary): string {
  return joinBlocks(section("Summary"), summary);
}

function renderProposedMarks(data: readonly MarkProposal[]): string {
  return renderAttemptList("Proposed marks", data);
}

function renderPlacedMarks(data: PlacedMarkAttempt[]): string {
  return renderAttemptList("Placed marks", data);
}

function renderFailedMarks(data: FailedMarkAttempt[]): string {
  return renderAttemptList("Failed marks", data);
}

function renderAnalysis(analysis: Analysis): string {
  return joinBlocks(
    section("Analysis"),
    joinLines(
      analysis.thesis && `Thesis: ${analysis.thesis}`,
      analysis.audience && `Audience: ${analysis.audience}`,
      listOf("Claims, in order:", analysis.claims, { numbered: true }),
      listOf(
        "Outline:",
        analysis.outline.map(
          (entry) => `lines ${entry.first_line}-${entry.last_line}: ${entry.gist}`,
        ),
      ),
      listOf("Strengths:", analysis.strengths),
      listOf("Where a skeptical reader may resist:", analysis.risks),
    ),
  );
}

function renderAttemptList(
  header: string,
  attempts: readonly {
    selectedText: string;
    comment: string;
    label?: string;
    error?: string;
  }[],
): string {
  return joinBlocks(
    section(header),
    attempts.map((attempt) =>
      joinLines(
        `"${attempt.selectedText}"`,
        attempt.comment,
        ...(attempt.label ? [attempt.label] : []),
        ...(attempt.error ? [`error: ${attempt.error}`] : []),
      ),
    ),
  );
}

/** For types without a renderer: a section named after the type, then the data as an indented
 * list. */
export function renderData(type: string, data: unknown): string {
  return joinBlocks(section(type), dataLines(data, "").join("\n"));
}

function dataLines(value: unknown, indent: string): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => nested(`${indent}- `, item, indent));
  }
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, field]) =>
      nested(`${indent}${key}: `, field, indent),
    );
  }
  return [`${indent}${String(value)}`];
}

/** A value after a label: on the same line when it's a scalar, indented below it otherwise. */
function nested(label: string, value: unknown, indent: string): string[] {
  if (value !== null && typeof value === "object") {
    return [label.trimEnd(), ...dataLines(value, `${indent}  `)];
  }
  return [`${label}${String(value)}`];
}
