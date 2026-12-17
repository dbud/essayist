import { assert, assertEquals } from "@std/assert";
import { Exit, Result, Schema } from "effect";
import { test } from "vitest";

import type { Step } from "#/flow/step.ts";
import { marksOutput } from "#/reviews/outputs/marks.ts";
import { summaryOutput } from "#/reviews/outputs/summary.ts";
import { reviewSteps } from "#/reviews/steps.ts";
import { CallConfig } from "#/reviews/steps/call.ts";

import { constant, local, upstream } from "./bindings.ts";
import { checkPass, withModel } from "./check.ts";
import { compilePass } from "./compile.ts";
import { parsePass } from "./document.ts";

const check = (yaml: string) => {
  const parsed = parsePass(yaml);
  assert(Result.isSuccess(parsed), Result.isFailure(parsed) ? parsed.failure.message : "");
  const checked = checkPass(parsed.success);
  assert(Result.isSuccess(checked), Result.isFailure(checked) ? checked.failure.message : "");
  return checked.success;
};

const compile = (yaml: string) => compilePass(check(yaml));

const PASS = `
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
    prompt: ["Scan it.", "{{labels}}", "{{analyze}}", "{{essay}}"]
    output: marks
    labels: [grammar]
    repair:
      rounds: 2
      prompt: ["Repair these.", "{{rejected}}"]
  synthesize:
    prompt: "Summarize {{mechanics}}."
    output: summary
    models: [m/b]
`;

test("compilePass -- unrolls a committing step and wires references to the last node of a step", () => {
  const { graph, plan, result } = compile(PASS);

  assertEquals(
    graph.nodes.map(({ id, kind, dependsOn }) => [id, kind, dependsOn]),
    [
      ["essay", "essay", []],
      ["analyze", "call", ["essay"]],
      ["mechanics.call", "call", ["analyze", "essay"]],
      ["mechanics.commit", "marks.commit", ["mechanics.call"]],
      ["mechanics.repair1", "call", ["mechanics.commit"]],
      ["mechanics.commit1", "marks.commit", ["mechanics.repair1"]],
      ["mechanics.repair2", "call", ["mechanics.commit1"]],
      ["mechanics.commit2", "marks.commit", ["mechanics.repair2"]],
      ["mechanics", "forward", ["mechanics.commit", "mechanics.commit1", "mechanics.commit2"]],
      ["synthesize", "call", ["mechanics"]],
    ],
  );
  assertEquals(
    plan,
    new Map([
      ["analyze", ["analyze"]],
      [
        "mechanics",
        [
          "mechanics.call",
          "mechanics.commit",
          "mechanics.repair1",
          "mechanics.commit1",
          "mechanics.repair2",
          "mechanics.commit2",
          "mechanics",
        ],
      ],
      ["synthesize", ["synthesize"]],
    ]),
  );
  assertEquals(result, { step: "synthesize", type: "summary" });
});

test("compilePass -- gives each node everything it needs in its config", () => {
  const { graph } = compile(PASS);
  const config = (id: string) => graph.nodes.find((node) => node.id === id)?.config;

  assertEquals(config("essay"), {});
  assertEquals(config("analyze"), {
    system: "You are an editor.",
    prompt: ["Read it. {{essay}}"],
    models: ["m/a"],
    writes: "analysis",
    schema: { type: "object", properties: { thesis: { type: "string" } } },
    bindings: { essay: upstream("essay") },
  });
  assertEquals(Schema.decodeUnknownSync(CallConfig)(config("mechanics.call")).bindings, {
    labels: constant("- grammar: Grammar, mechanics, usage"),
    analyze: upstream("analyze"),
    essay: upstream("essay"),
  });
  assertEquals(config("mechanics.commit"), { labels: ["grammar"] });
  assertEquals(config("mechanics.repair1"), {
    system: "You are an editor.",
    prompt: ["Repair these.", "{{rejected}}"],
    models: ["m/a"],
    writes: "marks.proposed",
    schema: marksOutput.jsonSchema,
    bindings: { rejected: local("marks.rejected") },
  });
  assertEquals(config("mechanics"), { types: ["marks"] });
  assertEquals(config("synthesize"), {
    system: "You are an editor.",
    prompt: ["Summarize {{mechanics}}."],
    models: ["m/b"],
    writes: "summary",
    schema: summaryOutput.jsonSchema,
    bindings: { mechanics: upstream("mechanics") },
  });
});

test("compilePass -- every node is of a registered step and its config decodes", () => {
  const steps: Readonly<Record<string, Step<unknown, unknown, unknown>>> = reviewSteps;

  for (const { id, kind, config } of compile(PASS).graph.nodes) {
    assert(Object.hasOwn(steps, kind), `no step of kind "${kind}"`);
    assert(Exit.isSuccess(Schema.decodeUnknownExit(steps[kind].config)(config)), `node "${id}"`);
  }
});

test("compilePass -- a committing step without a repair prompt has no repair rounds", () => {
  const { graph } = compile(`
name: No repair
models: [m/a]
result: summary
labels:
  grammar: Grammar
steps:
  marks:
    prompt: "{{essay}}"
    output: marks
    labels: [grammar]
  summary:
    prompt: "{{marks}}"
    output: summary
`);

  assertEquals(
    graph.nodes.map(({ id }) => id),
    ["essay", "marks.call", "marks.commit", "marks", "summary"],
  );
});

test("compilePass -- the refs given to a ref input are the config of its node, none by default", () => {
  const pass = check(`
name: Judge
models: [m/a]
result: summary
steps:
  summary:
    prompt: ["{{attachments}}", "{{brief}}", "{{reviews}}"]
    output: summary
`);
  const versions = [{ fileId: "f1", versionId: "v1" }];

  const { graph } = compilePass(pass, { attachments: versions });

  assertEquals(
    graph.nodes.slice(0, 3).map(({ id, config }) => [id, config]),
    [
      ["brief", {}],
      ["attachments", versions],
      ["reviews", []],
    ],
  );
});

test("compilePass -- a run input gets a node only when a step refers to it", () => {
  const { graph } = compile(`
name: Brief
models: [m/a]
result: summary
labels:
  grammar: Grammar
steps:
  marks:
    prompt: "{{essay}}"
    output: marks
    labels: [grammar]
    repair:
      prompt: ["{{brief}}", "{{rejected}}"]
  summary:
    prompt: "{{marks}}"
    output: summary
`);

  assertEquals(
    graph.nodes.slice(0, 3).map(({ id, kind, dependsOn }) => [id, kind, dependsOn]),
    [
      ["essay", "essay", []],
      ["brief", "brief", []],
      ["marks.call", "call", ["essay"]],
    ],
  );
  assertEquals(graph.nodes.find(({ id }) => id === "marks.repair1")?.dependsOn, [
    "marks.commit",
    "brief",
  ]);
  assert(!compile(PASS).graph.nodes.some(({ id }) => id === "brief"));
});

test("withModel -- asks a single model in every step", () => {
  const pass = check(`
name: Review
models: [m/a, m/b]
result: summary
steps:
  analyze:
    prompt: "Read it. {{essay}}"
    output: text
    models: [m/c]
  summary:
    prompt: "Summarize {{analyze}}"
    output: summary
`);
  const { graph } = compilePass(withModel(pass, "m/d"));
  const models = graph.nodes.map(({ config }) => (config as { models?: string[] }).models);
  assertEquals(
    models.filter((names) => names !== undefined),
    [["m/d"], ["m/d"]],
  );
});

const EFFORT_PASS = `
name: Review
models: [m/a]
effort: low
result: summary
steps:
  analyze:
    prompt: "Read it. {{essay}}"
    output: text
    effort: high
  summary:
    prompt: "Summarize {{analyze}}"
    output: summary
`;

test("compilePass -- a step's effort takes the place of the effort of the pass", () => {
  const efforts = compilePass(check(EFFORT_PASS))
    .graph.nodes.filter(({ kind }) => kind === "call")
    .map(({ config }) => (config as { effort?: string }).effort);
  assertEquals(efforts, ["high", "low"]);
});
