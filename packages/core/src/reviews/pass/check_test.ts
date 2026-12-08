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
    repair:
      rounds: 2
      prompt: ["Repair these.", "{{labels}}", "{{rejected}}"]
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
      {
        id: "mechanics",
        inputs: ["analyze", "essay"],
        fields: { labels: ["grammar"] },
      },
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

test("checkPass -- binds the rejected marks only in the repair prompt, with its own inputs", () => {
  const yaml = (prompt: string) => `
name: Repair
models: [m/a]
result: summary
labels:
  grammar: Grammar
steps:
  marks:
    prompt: "${prompt}"
    output: marks
    labels: [grammar]
    repair:
      prompt: "{{rejected}} around {{essay}}"
  summary:
    prompt: "{{marks}}"
    output: summary
`;

  const checked = check(yaml("{{essay}}"));
  assert(Result.isSuccess(checked), Result.isFailure(checked) ? checked.failure.message : "");
  const [marks] = checked.success.steps;
  assertEquals([marks.inputs, marks.repairInputs], [["essay"], ["essay"]]);

  assertEquals(problems(yaml("{{rejected}}")), ['step "marks": {{rejected}} refers to nothing']);
});

test("checkPass -- reports a problem in the system prompt once, and reads its inputs for repairs", () => {
  const yaml = (system: string) => `
name: System
models: [m/a]
system: "${system}"
result: summary
labels:
  grammar: Grammar
steps:
  marks:
    prompt: "Mark it."
    output: marks
    labels: [grammar]
    repair:
      prompt: "{{rejected}}"
  summary:
    prompt: "{{marks}}"
    output: summary
`;

  assertEquals(problems(yaml("{{nowhere}}")), [
    'step "marks": {{nowhere}} refers to nothing',
    'step "summary": {{nowhere}} refers to nothing',
  ]);

  const checked = check(yaml("Read {{essay}}."));
  assert(Result.isSuccess(checked), Result.isFailure(checked) ? checked.failure.message : "");
  const [marks] = checked.success.steps;
  assertEquals([marks.inputs, marks.repairInputs], [["essay"], ["essay"]]);
});

test("checkPass -- reports a repair on a step whose output type has no commit", () => {
  assertEquals(
    problems(`
name: Repair
models: [m/a]
result: summary
steps:
  summary:
    prompt: Write it.
    output: summary
    repair:
      prompt: "{{rejected}}"
`),
    ['step "summary": repair: output type "summary" has no commit'],
  );
});
