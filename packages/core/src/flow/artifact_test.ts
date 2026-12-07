import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { Effect, Schema } from "effect";
import { test } from "vitest";

import { artifactTypeFromJsonSchema } from "./artifact.ts";

const claims = () =>
  Effect.runPromise(
    artifactTypeFromJsonSchema("claims", {
      type: "object",
      properties: { claims: { type: "array", items: { type: "string" } } },
      required: ["claims"],
    }),
  );

test("artifactTypeFromJsonSchema -- defines a type that checks its data", async () => {
  const { type, schema } = await claims();

  assertEquals(type, "claims");
  assertEquals(Schema.decodeUnknownSync(schema)({ claims: ["a"] }), { claims: ["a"] });
  assertThrows(() => Schema.decodeUnknownSync(schema)({ claims: [1] }));
});

test("artifactTypeFromJsonSchema -- rejects a keyword it can't translate", async () => {
  await assertRejects(() =>
    Effect.runPromise(
      artifactTypeFromJsonSchema("items", { type: "array", contains: { type: "string" } }),
    ),
  );
});
