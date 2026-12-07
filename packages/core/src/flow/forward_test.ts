import { assertEquals } from "@std/assert";
import { Effect, Schema } from "effect";
import { test } from "vitest";

import { artifactType } from "./artifact.ts";
import { type ForwardSpec, forwardStep } from "./forward.ts";
import { defineRegistry } from "./registry.ts";
import { FlowRunner } from "./runner.ts";
import { step } from "./step.ts";
import type { FlowGraph, FlowRunResult, FlowTypes } from "./types.ts";

interface HelperTypes extends FlowTypes {
  nodes: {
    source: { text: string };
    relay: ForwardSpec;
  };
  artifacts: {
    text: string;
    token: string;
  };
  events: never;
}

type HelperStepTypes = Pick<HelperTypes, "artifacts" | "events">;

const registry = defineRegistry({
  artifacts: { text: artifactType(Schema.String), token: artifactType(Schema.String) },
  steps: {
    source: step<HelperStepTypes>()({
      payload: Schema.Struct({ text: Schema.String }),
      execute: ({ text }, { artifact }) =>
        Effect.succeed([artifact("text", text), artifact("token", text.toUpperCase())]),
    }),
    relay: forwardStep<HelperStepTypes>(),
  },
});

const run = (
  flow: FlowRunner<HelperTypes>,
  graph: FlowGraph<HelperTypes>,
): Promise<FlowRunResult<HelperTypes>> => Effect.runPromise(flow.run(graph));

test("forward -- re-emits selected types, keeping the producer", async () => {
  const flow = new FlowRunner<HelperTypes>({ registry });

  const graph: FlowGraph<HelperTypes> = {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], payload: { text: "hi" } },
      {
        id: "r",
        kind: "relay",
        dependsOn: ["a"],
        payload: { types: ["text"] },
      },
    ],
  };

  const result = await run(flow, graph);

  assertEquals(result.status, "completed");
  assertEquals(result.artifacts, [
    { type: "text", data: "hi", producedBy: "a" },
    { type: "token", data: "HI", producedBy: "a" },
    { type: "text", data: "hi", producedBy: "a" },
  ]);
});
