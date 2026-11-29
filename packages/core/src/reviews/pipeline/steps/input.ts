import { Option } from "effect";

import { renderTemplate } from "#/config/template.ts";
import type { Category, ResolvedPrompts } from "#/config/types.ts";
import type { Artifact, Artifacts, ArtifactType } from "#/flow/types.ts";
import type { ReviewTypes } from "#/reviews/pipeline/graph.ts";
import type { FailedMarkAttempt, PlacedMarkAttempt } from "#/reviews/types.ts";
import { bulletList, joinBlocks, joinLines, listOf, section } from "#/text/markdown.ts";

import type { Analysis } from "./analyze.ts";
import type { MarkProposal } from "./mark.ts";

/** Renders a prompt for a model call: delegates to renderTemplate. */
export function renderPrompt(body: string, variables?: Record<string, string>): string {
  return renderTemplate(body, variables);
}

/**
 * The unit's allowed mark labels, with descriptions, as a prompt section; undefined for units that
 * place no marks.
 */
export function renderCategories(categories: readonly Category[]): string | undefined {
  if (categories.length === 0) return undefined;
  return joinBlocks(
    section("Allowed labels"),
    bulletList(
      categories.map((category) =>
        Option.match(category.description, {
          onNone: () => category.label,
          onSome: (description) => `${category.label}: ${description}`,
        }),
      ),
    ),
  );
}

// One renderer per artifact type: how the artifact reads inside a model call input. Exhaustive over
// the vocabulary, so a new artifact type cannot reach a prompt without a rendering.
const ARTIFACT_RENDERERS = {
  content: renderContent,
  analysis: renderAnalysis,
  "mark.proposals": renderProposedMarks,
  "mark.placed": renderPlacedMarks,
  "mark.failed": renderFailedMarks,
  summary: renderSummary,
} satisfies {
  [A in ArtifactType<ReviewTypes>]: (data: ReviewTypes["artifacts"][A]) => string;
};

function renderArtifact(artifact: Artifact<ReviewTypes>): string {
  const render = ARTIFACT_RENDERERS[artifact.type] as (data: unknown) => string;
  return render(artifact.data);
}

function renderContent(data: string): string {
  return joinBlocks(section("Essay (numbered lines)"), data);
}

function renderSummary(data: string): string {
  return joinBlocks(section("Summary"), data);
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

/** Build the input of a model call: the prompts of the unit followed by the rendered dependency
 * artifacts in dependsOn order. buildReviewGraph wires the essay last, so it anchors the prompt. */
export function composeCallInput(prompts: ResolvedPrompts, inputs: Artifacts<ReviewTypes>): string {
  return joinBlocks(
    prompts.system,
    prompts.instructions,
    prompts.directive,
    prompts.categories,
    ...inputs.all.map(renderArtifact),
  );
}

const REPAIR_CONTEXT_LINES = 5;

const REPAIR_PREAMBLE = [
  "Repair the following marks: each one failed to match the essay text.",
  "Return corrected marks for these attempts only, quoting text exactly as it appears in the content below.",
];

/** Build the input of a repair call: system prompt and instructions, then
 * a context window around each failed attempt. The full essay is not included; each window carries
 * its slice of it. */
export function composeRepairInput(
  prompts: ResolvedPrompts,
  inputs: Artifacts<ReviewTypes>,
): string {
  const content = inputs.one("content");
  const failed = inputs.of("mark.failed").flat();
  return joinBlocks(
    prompts.system,
    prompts.instructions,
    prompts.categories,
    REPAIR_PREAMBLE,
    ...failed.map((attempt) =>
      joinBlocks(section("Failed mark"), failedAttemptBody(attempt, content)),
    ),
  );
}

function failedAttemptBody(attempt: FailedMarkAttempt, essay: string): string {
  const lines = essay.split("\n");
  const hint = attempt.lineHint;
  const from = Math.max(1, (hint ?? 1) - REPAIR_CONTEXT_LINES);
  const to = Math.min(lines.length, (hint ?? lines.length) + REPAIR_CONTEXT_LINES);
  return joinLines(
    `Attempted span: "${attempt.selectedText}"`,
    `Comment: ${attempt.comment}`,
    `Error: ${attempt.error}`,
    "",
    hint ? `Content around line ${hint}:` : "Content:",
    lines.slice(from - 1, to),
  );
}
