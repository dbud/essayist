import { assert, assertEquals } from "@std/assert";
import { Exit, Result, Schema } from "effect";
import { test } from "vitest";

import { ForwardConfig } from "#/flow/forward.ts";
import { constant, local, upstream } from "#/reviews/pipeline/bindings.ts";
import { CallConfig } from "#/reviews/pipeline/steps/call.ts";
import { marksCommitStep } from "#/reviews/pipeline/steps/marks.ts";
import { ReviewPin } from "#/reviews/pipeline/steps/source.ts";

import { checkPass } from "./check.ts";
import { compilePass } from "./compile.ts";
import { parsePass } from "./document.ts";
import { marks, summary } from "./outputs.ts";

const PIN = { runId: "r", fileId: "f", versionId: "v" };

const compile = (yaml: string) => {
  const parsed = parsePass(yaml);
  assert(Result.isSuccess(parsed), Result.isFailure(parsed) ? parsed.failure.message : "");
  const checked = checkPass(parsed.success);
  assert(Result.isSuccess(checked), Result.isFailure(checked) ? checked.failure.message : "");
  return compilePass(checked.success, PIN);
};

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
  const { graph, plan } = compile(PASS);

  assertEquals(
    graph.nodes.map(({ id, kind, dependsOn }) => [id, kind, dependsOn]),
    [
      ["essay", "source", []],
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
});

test("compilePass -- gives each node everything it needs in its config", () => {
  const { graph } = compile(PASS);
  const config = (id: string) => graph.nodes.find((node) => node.id === id)?.config;

  assertEquals(config("essay"), PIN);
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
  assertEquals(config("mechanics.commit"), {
    pin: PIN,
    fields: { labels: ["grammar"] },
  });
  assertEquals(config("mechanics.repair1"), {
    system: "You are an editor.",
    prompt: ["Repair these.", "{{rejected}}"],
    models: ["m/a"],
    writes: "marks.proposed",
    schema: marks.jsonSchema,
    bindings: { rejected: local("marks.rejected") },
  });
  assertEquals(config("mechanics"), { types: ["marks"] });
  assertEquals(config("synthesize"), {
    system: "You are an editor.",
    prompt: ["Summarize {{mechanics}}."],
    models: ["m/b"],
    writes: "summary",
    schema: summary.jsonSchema,
    bindings: { mechanics: upstream("mechanics") },
  });
});

test("compilePass -- every config decodes with the config schema of its node kind", () => {
  const configs: Readonly<Record<string, Schema.Codec<unknown, Schema.Json>>> = {
    source: ReviewPin,
    call: CallConfig,
    "marks.commit": marksCommitStep.config,
    forward: ForwardConfig,
  };

  for (const { id, kind, config } of compile(PASS).graph.nodes) {
    assert(Object.hasOwn(configs, kind), `no config schema for kind "${kind}"`);
    assert(Exit.isSuccess(Schema.decodeUnknownExit(configs[kind])(config)), `node "${id}"`);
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
