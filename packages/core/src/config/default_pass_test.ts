/// <reference types="vite/client" />

import { assert, assertEquals } from "@std/assert";
import { Result } from "effect";
import { test } from "vitest";

import { checkPass } from "#/reviews/pass/check.ts";
import { compilePass } from "#/reviews/pass/compile.ts";
import { parsePass } from "#/reviews/pass/document.ts";

import defaultPass from "./default_pass.yaml?raw";

test("default_pass.yaml -- parses, checks and compiles", () => {
  const parsed = parsePass(defaultPass);
  assert(Result.isSuccess(parsed), Result.isFailure(parsed) ? parsed.failure.message : "");
  const checked = checkPass(parsed.success);
  assert(Result.isSuccess(checked), Result.isFailure(checked) ? checked.failure.message : "");

  const { plan } = compilePass(checked.success, { runId: "r", fileId: "f", versionId: "v" });

  assertEquals([...plan.keys()], ["analyze", "mechanics", "structure", "argument", "synthesize"]);
  assertEquals(plan.get("mechanics"), [
    "mechanics.call",
    "mechanics.commit",
    "mechanics.repair1",
    "mechanics.commit1",
    "mechanics",
  ]);
});
