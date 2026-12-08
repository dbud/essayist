import { assert, assertEquals, assertThrows } from "@std/assert";
import { Result, Schema } from "effect";
import { test } from "vitest";

import { fromJsonSchema, toJsonSchema } from "./json_schema.ts";

test("fromJsonSchema -- a schema that checks its data", () => {
  const translated = fromJsonSchema({
    type: "object",
    properties: { claims: { type: "array", items: { type: "string" } } },
    required: ["claims"],
  });

  assert(Result.isSuccess(translated));
  const decode = Schema.decodeUnknownSync(translated.success);
  assertEquals(decode({ claims: ["a"] }), { claims: ["a"] });
  assertThrows(() => decode({ claims: [1] }));
});

test("fromJsonSchema -- rejects a keyword it can't translate", () => {
  assert(Result.isFailure(fromJsonSchema({ type: "array", contains: { type: "string" } })));
});

test("toJsonSchema -- keeps descriptions and translates back to the same checks", () => {
  const Note = Schema.Struct({ text: Schema.String.annotate({ description: "The note." }) });

  const jsonSchema = toJsonSchema(Note);
  assertEquals(jsonSchema.properties, { text: { type: "string", description: "The note." } });

  const translated = fromJsonSchema(jsonSchema);
  assert(Result.isSuccess(translated));
  assertEquals(Schema.decodeUnknownSync(translated.success)({ text: "a" }), { text: "a" });
  assertThrows(() => Schema.decodeUnknownSync(translated.success)({ text: 1 }));
});

test("toJsonSchema and fromJsonSchema -- carry extension keywords over as annotations", () => {
  const Quote = Schema.Struct({ text: Schema.String.annotate({ "x-stub": "quote" }) });

  const jsonSchema = toJsonSchema(Quote);
  assertEquals(jsonSchema.properties, { text: { type: "string", "x-stub": "quote" } });

  const translated = fromJsonSchema(jsonSchema);
  assert(Result.isSuccess(translated));
  assertEquals(toJsonSchema(translated.success).properties, jsonSchema.properties);
});
