import { assertEquals } from "@std/assert";
import { Effect, Schema } from "effect";
import { test } from "vitest";

import { artifactType } from "./artifact.ts";
import { forwardStep } from "./forward.ts";
import { FlowRunner } from "./runner.ts";
import { step } from "./step.ts";

const text = artifactType("text", Schema.String);
const token = artifactType("token", Schema.String);

const source = step()({
  config: Schema.Struct({ text: Schema.String }),
  run: ({ text: value }, { artifact }) =>
    Effect.all([artifact(text, value), artifact(token, value.toUpperCase())]),
});

test("forward -- passes on the inputs of its types, keeping their producer", async () => {
  const flow = new FlowRunner({ steps: { source, forward: forwardStep } });

  const result = await Effect.runPromise(
    flow.run({
      nodes: [
        { id: "a", kind: "source", dependsOn: [], config: { text: "hi" } },
        { id: "f", kind: "forward", dependsOn: ["a"], config: { types: ["text"] } },
      ],
    }),
  );

  assertEquals(result.status, "completed");
  assertEquals(result.artifacts, [
    { type: "text", data: "hi", producedBy: "a" },
    { type: "token", data: "HI", producedBy: "a" },
    { type: "text", data: "hi", producedBy: "a" },
  ]);
});
