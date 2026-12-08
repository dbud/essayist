import { assert, assertEquals } from "@std/assert";
import { Cause, Effect, Exit, Layer, Result, Schema } from "effect";
import { test } from "vitest";

import { type Artifact, encodeArtifact } from "#/flow/artifact.ts";
import { inputsOf } from "#/flow/inputs.ts";
import { ModelClient } from "#/model/service.ts";

import { type CallConfig, type CallEvent, callStep, PromptRenderError } from "./call.ts";

const CONFIG: CallConfig = {
  system: "You are an editor.",
  prompt: ["Labels:\n{{labels}}", "Thesis: {{analyze.thesis}}", "Marks:\n{{mechanics}}"],
  models: ["m/a"],
  writes: "summary",
  schema: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
  },
  constants: { labels: "- grammar: Grammar" },
};

const INPUTS: readonly Artifact[] = [
  { type: "analysis", data: { thesis: "Cities need trees." }, producedBy: "analyze" },
  { type: "marks", data: [{ comment: "a" }], producedBy: "mechanics" },
  { type: "marks", data: [{ comment: "b" }], producedBy: "mechanics" },
];

const runCall = (config: CallConfig, inputs: readonly Artifact[]) => {
  const prompts: string[] = [];
  const events: CallEvent[] = [];
  const client = Layer.succeed(
    ModelClient,
    ModelClient.of({
      callModelStructured: (input, schema) => {
        prompts.push(input);
        return Effect.orDie(Schema.decodeUnknownEffect(schema)({ text: "Done." }));
      },
    }),
  );
  const exit = Effect.runSyncExit(
    callStep
      .run(config, {
        inputs: inputsOf(inputs),
        emit: (event) => Effect.sync(() => void events.push(event)),
        artifact: (artifactType, data) => encodeArtifact(artifactType, data, "synthesize"),
      })
      .pipe(Effect.provide(client)),
  );
  return { exit, prompts, events };
};

test("callStep -- renders the blocks from constants and inputs and writes the output", () => {
  const { exit, prompts, events } = runCall(CONFIG, INPUTS);

  assert(Exit.isSuccess(exit));
  assertEquals(exit.value, [
    { type: "summary", data: { text: "Done." }, producedBy: "synthesize" },
  ]);
  assertEquals(prompts, [
    [
      "You are an editor.",
      "Labels:\n- grammar: Grammar",
      "Thesis: Cities need trees.",
      "Marks:\n- comment: a\n- comment: b",
    ].join("\n\n"),
  ]);
  assertEquals(events, [{ type: "output", output: { text: "Done." } }]);
});

test("callStep -- fails with every reference it can't fill", () => {
  const { exit, prompts } = runCall(
    { ...CONFIG, system: "", prompt: ["{{analyze.claims}}", "{{structure}}"] },
    INPUTS,
  );

  assert(Exit.isFailure(exit));
  const error = Cause.findError(exit.cause);
  assert(Result.isSuccess(error) && error.success instanceof PromptRenderError);
  assertEquals(
    error.success.errors.map((templateError) => templateError.message),
    ['{{analyze.claims}}: no field "claims"', '{{structure}}: nothing named "structure"'],
  );
  assertEquals(prompts, []);
});
