import { assert, assertEquals } from "@std/assert";
import { Exit, Schema } from "effect";
import { test } from "vitest";

import type { PassDocument } from "./document.ts";
import { marks } from "./outputs.ts";
import { constant } from "./scope.ts";

const pass: PassDocument = {
  name: "Pass",
  models: ["m/a"],
  result: "summary",
  labels: { grammar: "Grammar, mechanics, usage", tone: "Voice and register" },
  steps: {},
};

const decodeFields = Schema.decodeUnknownExit(marks.fields);

test("marks -- takes labels and an optional number of repair rounds", () => {
  assert(Exit.isSuccess(decodeFields({ labels: ["grammar"] })));
  assert(Exit.isSuccess(decodeFields({ labels: ["grammar"], repair: 2 })));
  assert(Exit.isFailure(decodeFields({ labels: [] })));
  assert(Exit.isFailure(decodeFields({ labels: ["grammar"], repair: -1 })));
});

test("marks -- reports labels missing from the pass", () => {
  assertEquals(marks.check?.({ labels: ["grammar", "style", "voice"] }, pass), [
    "unknown labels: style, voice",
  ]);
  assertEquals(marks.check?.({ labels: ["tone"] }, pass), []);
});

test("marks -- gives the prompt its labels with their descriptions", () => {
  assertEquals(marks.scope?.({ labels: ["tone", "grammar"] }, pass), {
    labels: constant("- tone: Voice and register\n- grammar: Grammar, mechanics, usage"),
  });
});

test("marks -- one repair round by default", () => {
  assertEquals(marks.commit?.rounds({ labels: ["grammar"] }), 1);
  assertEquals(marks.commit?.rounds({ labels: ["grammar"], repair: 0 }), 0);
});
