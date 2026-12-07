import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { joinBlocks, joinLines } from "./markdown.ts";

test("joinBlocks -- drops empty blocks and flattens one level", () => {
  assertEquals(joinBlocks("a", "", undefined, false, ["b", "c"], [], "d"), "a\n\nb\n\nc\n\nd");
});

test("joinBlocks -- undelivered conditionals produce no blocks", () => {
  // oxlint-disable-next-line eslint/no-constant-binary-expression -- fixture by design
  assertEquals(joinBlocks("a", true && "b", false && "c"), "a\n\nb");
});

test("joinLines -- keeps blank separator lines", () => {
  assertEquals(joinLines("a", "", "b", undefined, false, ["c", "d"]), "a\n\nb\nc\nd");
});
