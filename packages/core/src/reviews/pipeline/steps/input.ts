import { Effect } from "effect";

import type { InputCountError, InputError, Inputs } from "#/flow/inputs.ts";
import { joinBlocks, joinLines, section } from "#/text/markdown.ts";

import { markArtifacts, type RejectedMark } from "./marks.ts";
import { content } from "./source.ts";

const REPAIR_CONTEXT_LINES = 5;

const REPAIR_PREAMBLE = [
  "Repair the following marks: each one was rejected, for the reason given.",
  "Return corrected marks for these attempts only, quoting text exactly as it appears in the content below.",
];

/** `prompt`, then a window of the essay around each rejected mark instead of the whole essay. */
export function composeRepairInput(
  prompt: string,
  inputs: Inputs,
): Effect.Effect<string, InputError | InputCountError> {
  return Effect.gen(function* () {
    const essay = yield* inputs.one(content);
    const rejected = (yield* inputs.of(markArtifacts.rejected)).flat();
    return joinBlocks(
      prompt,
      REPAIR_PREAMBLE,
      ...rejected.map((mark) =>
        joinBlocks(section("Rejected mark"), rejectedMarkBody(mark, essay)),
      ),
    );
  });
}

function rejectedMarkBody(mark: RejectedMark, essay: string): string {
  const lines = essay.split("\n");
  const hint = mark.lineHint;
  const from = Math.max(1, (hint ?? 1) - REPAIR_CONTEXT_LINES);
  const to = Math.min(lines.length, (hint ?? lines.length) + REPAIR_CONTEXT_LINES);
  return joinLines(
    `Attempted span: "${mark.selectedText}"`,
    `Comment: ${mark.comment}`,
    `Reason: ${mark.reason}`,
    "",
    hint ? `Content around line ${hint}:` : "Content:",
    lines.slice(from - 1, to),
  );
}
