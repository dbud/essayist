import { Option } from "effect";

import { renderTemplate } from "#/config/template.ts";
import type { Category, ResolvedPrompts } from "#/config/types.ts";
import type { ArtifactDef } from "#/flow/registry.ts";
import type { Artifact, Artifacts } from "#/flow/types.ts";
import { reviewArtifacts, type ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";
import type { FailedMarkAttempt } from "#/reviews/types.ts";
import { bulletList, joinBlocks, joinLines, section } from "#/text/markdown.ts";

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

/** Build the input of a model call: the prompts of the unit followed by the rendered dependency
 * artifacts in dependsOn order. buildReviewGraph wires the essay last, so it anchors the prompt. */
export function composeCallInput(
  prompts: ResolvedPrompts,
  inputs: Artifacts<ReviewStepTypes>,
): string {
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
  inputs: Artifacts<ReviewStepTypes>,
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

function renderArtifact({ type, data }: Artifact<ReviewStepTypes>): string {
  const { render }: ArtifactDef = reviewArtifacts[type];
  return render?.(data) ?? JSON.stringify(data, null, 2);
}
