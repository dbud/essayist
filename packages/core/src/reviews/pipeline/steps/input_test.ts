import { assertEquals } from "@std/assert";
import { test } from "vitest";

import type { ResolvedPrompts } from "#/config/types.ts";
import type { ArtifactDef } from "#/flow/artifact.ts";
import type { Artifact, Artifacts, ArtifactType } from "#/flow/types.ts";
import { reviewArtifacts, type ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";
import type { FailedMarkAttempt } from "#/reviews/types.ts";

import { composeCallInput, composeRepairInput } from "./input.ts";

const DEFS: Readonly<Record<string, ArtifactDef>> = reviewArtifacts;
const artifactDef = (type: string): ArtifactDef | undefined => DEFS[type];

const PROMPTS: ResolvedPrompts = {
  system: "You are an editor.",
  directive: "Review the essay.",
  instructions: "Quote exact spans.",
  categories: "",
};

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

const ANALYSIS = {
  thesis: "Drafts are raw material.",
  claims: [],
  outline: [{ first_line: 3, last_line: 11, gist: "Sets up drafts as raw material." }],
  strengths: [],
  risks: [],
};

test("composeCallInput -- renders an outline section as a line range", () => {
  const input = composeCallInput(
    PROMPTS,
    inputsOf({ type: "analysis", data: ANALYSIS, producedBy: "analyze" }),
    artifactDef,
  );

  assertEquals(input.includes("lines 3-11: Sets up drafts as raw material."), true);
});

test("composeCallInput -- prompts first, artifacts in order, essay last", () => {
  const input = composeCallInput(
    PROMPTS,
    inputsOf(
      { type: "analysis", data: ANALYSIS, producedBy: "analyze" },
      {
        type: "content",
        data: "     1: hello brave world",
        producedBy: "content",
      },
    ),
    artifactDef,
  );

  assertEquals(input.startsWith("You are an editor."), true);
  assertEquals(input.includes("## Analysis"), true);
  assertEquals(input.includes("Thesis: Drafts are raw material."), true);
  assertEquals(input.indexOf("## Analysis") < input.indexOf("## Essay (numbered lines)"), true);
  assertEquals(input.endsWith("     1: hello brave world"), true);
});

test("composeCallInput -- renders every artifact in dependsOn order", () => {
  const input = composeCallInput(
    PROMPTS,
    inputsOf(
      {
        type: "analysis",
        data: { ...ANALYSIS, thesis: "first" },
        producedBy: "analyze",
      },
      {
        type: "analysis",
        data: { ...ANALYSIS, thesis: "second" },
        producedBy: "analyze2",
      },
      { type: "content", data: "essay", producedBy: "content" },
    ),
    artifactDef,
  );

  assertEquals(input.indexOf("Thesis: first") < input.indexOf("Thesis: second"), true);
});

test("composeRepairInput -- windows content around the hinted line", () => {
  const essay = Array.from(
    { length: 20 },
    (_, i) => `${String(i + 1).padStart(6)}: line ${i + 1}`,
  ).join("\n");
  const failed: FailedMarkAttempt[] = [
    {
      selectedText: "line 10",
      comment: "fix this",
      lineHint: 10,
      marked: false,
      error: "selected text not found",
    },
  ];

  const input = composeRepairInput(
    PROMPTS,
    inputsOf(
      { type: "content", data: essay, producedBy: "content" },
      { type: "mark.failed", data: failed, producedBy: "mechanics.apply" },
    ),
  );

  assertEquals(input.includes("You are an editor."), true);
  assertEquals(input.includes('Attempted span: "line 10"'), true);
  assertEquals(input.includes("Error: selected text not found"), true);
  assertEquals(input.includes("Content around line 10:"), true);
  // Window covers lines 5..15; line 4 and line 16 are outside.
  assertEquals(input.includes("line 5"), true);
  assertEquals(input.includes("line 15"), true);
  assertEquals(input.includes("line 4:"), false);
  assertEquals(input.includes("line 16:"), false);
});

test("composeRepairInput -- attempts without a hint get the full essay", () => {
  const failed: FailedMarkAttempt[] = [
    {
      selectedText: "nowhere to anchor",
      comment: "find it",
      marked: false,
      error: "selected text not found",
    },
  ];

  const input = composeRepairInput(
    PROMPTS,
    inputsOf(
      { type: "content", data: "     1: only line", producedBy: "content" },
      { type: "mark.failed", data: failed, producedBy: "mechanics.apply" },
    ),
  );

  assertEquals(input.includes("     1: only line"), true);
  assertEquals(input.includes("Content around line"), false);
});
