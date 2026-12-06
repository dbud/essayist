import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { Effect, Schema } from "effect";
import { test } from "vitest";

import { artifactTypeFromJsonSchema } from "./artifact.ts";

test("artifactTypeFromJsonSchema -- defines a type that checks its data", async () => {
  const { schema } = await Effect.runPromise(
    artifactTypeFromJsonSchema({
      type: "object",
      properties: { claims: { type: "array", items: { type: "string" } } },
      required: ["claims"],
    }),
  );

  assertEquals(Schema.decodeUnknownSync(schema)({ claims: ["a"] }), { claims: ["a"] });
  assertThrows(() => Schema.decodeUnknownSync(schema)({ claims: [1] }));
});

test("artifactTypeFromJsonSchema -- rejects a keyword it can't translate", async () => {
  await assertRejects(() =>
    Effect.runPromise(artifactTypeFromJsonSchema({ type: "array", contains: { type: "string" } })),
  );
});
