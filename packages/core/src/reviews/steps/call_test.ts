import { assert, assertEquals } from "@std/assert";
import { Cause, Effect, Exit, Layer, Result, Schema } from "effect";
import { expect, test } from "vitest";

import { type Artifact, encodeArtifact } from "#/flow/artifact.ts";
import { artifactsOf } from "#/flow/artifacts.ts";
import { skip } from "#/flow/step.ts";
import type { ModelRequest } from "#/model/provider.ts";
import { ModelClient } from "#/model/service.ts";
import { constant, local, upstream } from "#/reviews/pass/bindings.ts";

import { type CallConfig, callStep, PromptRenderError } from "./call.ts";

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
  bindings: {
    labels: constant("- grammar: Grammar"),
    analyze: upstream("analyze"),
    mechanics: upstream("mechanics"),
  },
};

const INPUTS: readonly Artifact[] = [
  { type: "analysis", data: { thesis: "Cities need trees." }, producedBy: "analyze" },
  { type: "marks", data: [{ comment: "a" }], producedBy: "mechanics" },
  { type: "marks", data: [{ comment: "b" }], producedBy: "mechanics" },
];

const runCall = (config: CallConfig, inputs: readonly Artifact[]) => {
  const requests: ModelRequest[] = [];
  const client = Layer.succeed(
    ModelClient,
    ModelClient.of({
      callModelStructured: (request, schema) => {
        requests.push(request);
        return Effect.orDie(Schema.decodeUnknownEffect(schema)({ text: "Done." }));
      },
    }),
  );
  const exit = Effect.runSyncExit(
    callStep
      .run(config, {
        inputs: artifactsOf(inputs),
        emit: () => Effect.void,
        artifact: (artifactType, data) => encodeArtifact(artifactType, data, "synthesize"),
      })
      .pipe(Effect.provide(client)),
  );
  return { exit, requests };
};

test("callStep -- renders the blocks from constants and inputs and writes the output", () => {
  const { exit, requests } = runCall(CONFIG, INPUTS);

  assert(Exit.isSuccess(exit));
  assertEquals(exit.value, [
    { type: "summary", data: { text: "Done." }, producedBy: "synthesize" },
  ]);
  expect(requests).toEqual([
    {
      system: "You are an editor.",
      models: ["m/a"],
      prompt: [
        "Labels:\n- grammar: Grammar",
        "Thesis: Cities need trees.",
        "Marks:\n- comment: a\n- comment: b",
      ].join("\n\n"),
    },
  ]);
});

test("callStep -- asks with the effort of the config", () => {
  const { requests } = runCall({ ...CONFIG, effort: "low" }, INPUTS);

  assertEquals(
    requests.map(({ effort }) => effort),
    ["low"],
  );
});

test("callStep -- fails with every reference it can't fill", () => {
  const { exit, requests } = runCall(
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
  assertEquals(requests, []);
});

const REPAIR: CallConfig = {
  ...CONFIG,
  system: "",
  prompt: ["Repair these:\n{{rejected}}"],
  writes: "marks.proposed",
  bindings: { rejected: local("marks.rejected") },
};

test("callStep -- fills a local from the inputs of its artifact type", () => {
  const { exit, requests } = runCall(REPAIR, [
    ...INPUTS,
    { type: "marks.rejected", data: [{ comment: "c" }], producedBy: "mechanics.commit" },
  ]);

  assert(Exit.isSuccess(exit));
  expect(requests).toEqual([
    { system: "", prompt: "Repair these:\n- comment: c", models: ["m/a"] },
  ]);
});

test("callStep -- skips without calling the model when a local has no items", () => {
  const missing = runCall(REPAIR, INPUTS);
  const empty = runCall(REPAIR, [
    ...INPUTS,
    { type: "marks.rejected", data: [], producedBy: "mechanics.commit" },
  ]);

  for (const { exit, requests } of [missing, empty]) {
    assert(Exit.isSuccess(exit));
    assertEquals(exit.value, skip("nothing for rejected"));
    assertEquals(requests, []);
  }
});

test("callStep -- renders an upstream list without items as an empty list", () => {
  const { exit, requests } = runCall({ ...CONFIG, system: "", prompt: ["Marks: {{mechanics}}"] }, [
    { type: "marks", data: [], producedBy: "mechanics" },
  ]);

  assert(Exit.isSuccess(exit));
  expect(requests).toEqual([{ system: "", prompt: "Marks: []", models: ["m/a"] }]);
});
