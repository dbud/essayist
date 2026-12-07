import { assertEquals } from "@std/assert";
import { test } from "vitest";

import type { Artifact, Artifacts, ArtifactType } from "#/flow/types.ts";
import type { ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";

import { composeRepairInput } from "./input.ts";
import type { RejectedMark } from "./mark.ts";

const PROMPT = "You are an editor. Quote exact spans.";

function inputsOf(...artifacts: Artifact<ReviewStepTypes>[]): Artifacts<ReviewStepTypes> {
  const matching = <N extends ArtifactType<ReviewStepTypes>>(type: N) =>
    artifacts.filter((artifact) => artifact.type === type) as Artifact<ReviewStepTypes, N>[];
  return {
    all: artifacts,
    allOf: matching,
    of: (type) => matching(type).map((artifact) => artifact.data),
    one: (type) => {
      const matches = matching(type);
      if (matches.length !== 1) {
        throw new Error(`expected exactly one "${type}" artifact, got ${matches.length}`);
      }
      return matches[0].data;
    },
  };
}

test("composeRepairInput -- windows content around the hinted line", () => {
  const essay = Array.from(
    { length: 20 },
    (_, i) => `${String(i + 1).padStart(6)}: line ${i + 1}`,
  ).join("\n");
  const rejected: RejectedMark[] = [
    {
      selectedText: "line 10",
      comment: "fix this",
      label: "grammar",
      lineHint: 10,
      status: "rejected",
      reason: "selected text not found",
    },
  ];

  const input = composeRepairInput(
    PROMPT,
    inputsOf(
      { type: "content", data: essay, producedBy: "content" },
      { type: "mark.rejected", data: rejected, producedBy: "mechanics.apply" },
    ),
  );

  assertEquals(input.includes("You are an editor."), true);
  assertEquals(input.includes('Attempted span: "line 10"'), true);
  assertEquals(input.includes("Reason: selected text not found"), true);
  assertEquals(input.includes("Content around line 10:"), true);
  // Window covers lines 5..15; line 4 and line 16 are outside.
  assertEquals(input.includes("line 5"), true);
  assertEquals(input.includes("line 15"), true);
  assertEquals(input.includes("line 4:"), false);
  assertEquals(input.includes("line 16:"), false);
});

test("composeRepairInput -- attempts without a hint get the full essay", () => {
  const rejected: RejectedMark[] = [
    {
      selectedText: "nowhere to anchor",
      comment: "find it",
      label: "grammar",
      status: "rejected",
      reason: "selected text not found",
    },
  ];

  const input = composeRepairInput(
    PROMPT,
    inputsOf(
      { type: "content", data: "     1: only line", producedBy: "content" },
      { type: "mark.rejected", data: rejected, producedBy: "mechanics.apply" },
    ),
  );

  assertEquals(input.includes("     1: only line"), true);
  assertEquals(input.includes("Content around line"), false);
});
