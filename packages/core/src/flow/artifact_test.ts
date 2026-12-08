import { assert, assertEquals, assertThrows } from "@std/assert";
import { Result, Schema } from "effect";
import { test } from "vitest";

import { artifactTypeFromJsonSchema } from "./artifact.ts";

test("artifactTypeFromJsonSchema -- defines a type that checks its data", () => {
  const translated = artifactTypeFromJsonSchema("claims", {
    type: "object",
    properties: { claims: { type: "array", items: { type: "string" } } },
    required: ["claims"],
  });

  assert(Result.isSuccess(translated));
  const { type, schema } = translated.success;
  assertEquals(type, "claims");
  assertEquals(Schema.decodeUnknownSync(schema)({ claims: ["a"] }), { claims: ["a"] });
  assertThrows(() => Schema.decodeUnknownSync(schema)({ claims: [1] }));
});

test("artifactTypeFromJsonSchema -- rejects a keyword it can't translate", () => {
  assert(
    Result.isFailure(
      artifactTypeFromJsonSchema("items", { type: "array", contains: { type: "string" } }),
    ),
  );
});
