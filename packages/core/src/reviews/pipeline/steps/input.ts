import type { ResolvedPrompts } from "#/config/types.ts";
import type { ArtifactDef } from "#/flow/artifact.ts";
import type { Artifacts } from "#/flow/types.ts";
import { renderData, type ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";
import type { FailedMarkAttempt } from "#/reviews/types.ts";
import { joinBlocks, joinLines, section } from "#/text/markdown.ts";

/** The unit's prompts, then its inputs rendered in dependsOn order. The essay comes last, because
 * the graph lists the source as the last dependency. */
export function composeCallInput(
  prompts: ResolvedPrompts,
  inputs: Artifacts<ReviewStepTypes>,
  artifactDef: (type: string) => ArtifactDef | undefined,
): string {
  return joinBlocks(
    prompts.system,
    prompts.instructions,
    prompts.directive,
    prompts.categories,
    ...inputs.all.map(({ type, data }) => {
      const render = artifactDef(type)?.render;
      return render === undefined ? renderData(type, data) : render(data);
    }),
  );
}

const REPAIR_CONTEXT_LINES = 5;

const REPAIR_PREAMBLE = [
  "Repair the following marks: each one failed to match the essay text.",
  "Return corrected marks for these attempts only, quoting text exactly as it appears in the content below.",
];

/** The system prompt and instructions, then a window of the essay around each failed mark instead
 * of the whole essay. */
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
