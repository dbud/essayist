import { assert, assertEquals } from "@std/assert";
import { Result } from "effect";
import { test } from "vitest";

import { checkPass } from "./check.ts";
import { parsePass } from "./document.ts";

const check = (yaml: string) => {
  const parsed = parsePass(yaml);
  if (Result.isFailure(parsed)) throw new Error(parsed.failure.message);
  return checkPass(parsed.success);
};

const problems = (yaml: string) => {
  const checked = check(yaml);
  return Result.isFailure(checked) ? checked.failure.problems : [];
};

const VALID = `
name: Essay review
models: [m/a]
system: You are an editor.
result: synthesize
labels:
  grammar: Grammar, mechanics, usage
types:
  analysis:
    type: object
    properties: { thesis: { type: string } }
steps:
  analyze:
    prompt: "Read it. {{essay}}"
    output: analysis
  mechanics:
    prompt: ["Scan it.", "{{labels}}", "{{analyze.thesis}}", "{{essay}}"]
    output: marks
    labels: [grammar]
    repair: 2
  synthesize:
    prompt: "Summarize {{mechanics}}."
    output: summary
`;

test("checkPass -- gives each step its output type, fields and inputs", () => {
  const checked = check(VALID);

  assert(Result.isSuccess(checked), Result.isFailure(checked) ? checked.failure.message : "");
  assertEquals(
    checked.success.steps.map(({ id, inputs, fields }) => ({ id, inputs, fields })),
    [
      { id: "analyze", inputs: ["essay"], fields: {} },
      { id: "mechanics", inputs: ["analyze", "essay"], fields: { labels: ["grammar"], repair: 2 } },
      { id: "synthesize", inputs: ["mechanics"], fields: {} },
    ],
  );
});

test("checkPass -- reports every problem of the pass at once", () => {
  assertEquals(
    problems(`
name: Broken
models: [m/a]
result: notes
labels:
  grammar: Grammar
types:
  summary: { type: object }
steps:
  essay:
    prompt: "{{later}} and {{essay}}"
    output: text
  later:
    prompt: "{{later}} {{nowhere}} {{labels}} {{ two words }}"
    output: verdict
  notes:
    prompt: "{{later}}"
    output: marks
    labels: [grammar, style]
    lables: [grammar]
`),
    [
      'type "summary": the name of a built-in type',
      'step "essay": "essay" is the name of a run input',
      'step "essay": {{later}} refers to a later step',
      'step "later": unknown output type "verdict"',
      'step "later": {{two words}}: not a name or a dotted path',
      'step "later": {{later}} refers to the step itself',
      'step "later": {{nowhere}} refers to nothing',
      'step "later": {{labels}} refers to nothing',
      'step "notes": Expected no excess property\n  at ["lables"]',
      'result: step "notes" writes "marks", not a summary',
    ],
  );
});

test("checkPass -- reports labels the pass leaves undefined", () => {
  assertEquals(
    problems(`
name: Labels
models: [m/a]
result: summary
steps:
  marks:
    prompt: "{{labels}}"
    output: marks
    labels: [grammar]
  summary:
    prompt: "{{marks}}"
    output: summary
`),
    ['step "marks": unknown labels: grammar'],
  );
});

test("checkPass -- reports a result that names no step", () => {
  assertEquals(
    problems(`
name: Result
models: [m/a]
result: missing
steps:
  summary:
    prompt: Write it.
    output: summary
`),
    ['result: no step "missing"'],
  );
});

test("checkPass -- reports an output type binding a name already in use", () => {
  assertEquals(
    problems(`
name: Clash
models: [m/a]
result: summary
labels:
  grammar: Grammar
steps:
  labels:
    prompt: "{{essay}}"
    output: text
  marks:
    prompt: "{{labels}}"
    output: marks
    labels: [grammar]
  summary:
    prompt: "{{marks}}"
    output: summary
`),
    ['step "marks": the output type binds "labels", a name already in use'],
  );
});
