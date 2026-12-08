import { assert, assertEquals } from "@std/assert";
import { Exit, Schema } from "effect";
import { test } from "vitest";

import { constant } from "#/reviews/pipeline/bindings.ts";

import type { PassDocument } from "./document.ts";
import { marks } from "./outputs.ts";

const pass: PassDocument = {
  name: "Pass",
  models: ["m/a"],
  result: "summary",
  labels: { grammar: "Grammar, mechanics, usage", tone: "Voice and register" },
  steps: {},
};

const decodeFields = Schema.decodeUnknownExit(marks.fields);

test("marks -- takes a non-empty list of labels", () => {
  assert(Exit.isSuccess(decodeFields({ labels: ["grammar"] })));
  assert(Exit.isFailure(decodeFields({ labels: [] })));
});

test("marks -- reports labels missing from the pass", () => {
  assertEquals(marks.check?.({ labels: ["grammar", "style", "voice"] }, pass), [
    "unknown labels: style, voice",
  ]);
  assertEquals(marks.check?.({ labels: ["tone"] }, pass), []);
});

test("marks -- gives the prompt its labels with their descriptions", () => {
  assertEquals(marks.bindings?.({ labels: ["tone", "grammar"] }, pass), {
    labels: constant("- tone: Voice and register\n- grammar: Grammar, mechanics, usage"),
  });
});
