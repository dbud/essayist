import { assert, assertEquals } from "@std/assert";
import { Result, Schema } from "effect";
import { test } from "vitest";

import { parsePass, Prompt } from "./document.ts";

const problems = (text: string) => {
  const parsed = parsePass(text);
  return Result.isFailure(parsed) ? parsed.failure.message : "";
};

test("parsePass -- reads a pass, resolving anchors and keeping step order", () => {
  const text = `
name: Essay review
models: [m/a, m/b]
result: synthesize
labels:
  grammar: Grammar, mechanics, usage
steps:
  mechanics:
    prompt:
      - Scan for faults.
      - &rules Quote exact spans.
    output: marks
    labels: [grammar]
  synthesize:
    prompt: [Summarize., *rules]
    output: summary
`;
  const parsed = parsePass(text);

  assert(Result.isSuccess(parsed), problems(text));
  const { steps } = parsed.success;
  assertEquals(Object.keys(steps), ["mechanics", "synthesize"]);
  assertEquals(steps.synthesize.prompt, ["Summarize.", "Quote exact spans."]);
  assertEquals(steps.mechanics.labels, ["grammar"]);
});

test("Prompt -- decodes a single block as a list and encodes it back as a string", () => {
  assertEquals(Schema.decodeUnknownSync(Prompt)("Read it."), ["Read it."]);
  assertEquals(Schema.decodeUnknownSync(Prompt)(["Read it.", "Then mark it."]), [
    "Read it.",
    "Then mark it.",
  ]);
  assertEquals(Schema.encodeSync(Prompt)(["Read it."]), "Read it.");
  assertEquals(Schema.encodeSync(Prompt)(["Read it.", "Then mark it."]), [
    "Read it.",
    "Then mark it.",
  ]);
});

test("parsePass -- fails with the YAML syntax errors", () => {
  const reported = problems("name: [unclosed\nmodels: m/a");
  assert(reported.length > 0);
});

test("parsePass -- fails with every field the schema rejects", () => {
  const reported = problems(`
models: []
result: synthesize
steps:
  synthesize:
    output: summary
`);

  for (const field of ["name", "models", "prompt"]) {
    assert(reported.includes(field), `${field} is not reported in:\n${reported}`);
  }
});
