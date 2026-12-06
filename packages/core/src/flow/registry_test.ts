import { assertEquals, assertThrows } from "@std/assert";
import { Schema } from "effect";
import { test } from "vitest";

import { artifactType } from "./artifact.ts";
import { forwardStep } from "./forward.ts";
import { defineRegistry } from "./registry.ts";

const registry = defineRegistry({
  artifacts: {
    text: artifactType(Schema.String),
    count: artifactType(Schema.Int),
  },
  steps: {
    relay: forwardStep(),
  },
});

test("Registry -- Artifact decodes an artifact by its type and rejects data of another type", () => {
  const decode = Schema.decodeUnknownSync(registry.Artifact);

  assertEquals(decode({ type: "count", data: 3, producedBy: "n" }), {
    type: "count",
    data: 3,
    producedBy: "n",
  });
  assertThrows(() => decode({ type: "count", data: "three", producedBy: "n" }));
  assertThrows(() => decode({ type: "unknown", data: 3, producedBy: "n" }));
});

test("Registry -- extend adds artifact types and steps", () => {
  const extended = registry.extend({
    artifacts: { flag: artifactType(Schema.Boolean) },
    steps: { copy: forwardStep() },
  });

  assertEquals(Object.keys(extended.artifacts), ["text", "count", "flag"]);
  assertEquals(Object.keys(extended.steps), ["relay", "copy"]);
  assertEquals(
    Schema.decodeUnknownSync(extended.Artifact)({ type: "flag", data: true, producedBy: "n" }),
    { type: "flag", data: true, producedBy: "n" },
  );
});

test("Registry -- extend rejects a name that is already registered", () => {
  assertThrows(
    () => registry.extend({ artifacts: { text: artifactType(Schema.String) } }),
    Error,
    "already registered: text",
  );
  assertThrows(
    () => registry.extend({ steps: { relay: forwardStep() } }),
    Error,
    "already registered: relay",
  );
});
