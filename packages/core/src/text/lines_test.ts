import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { numberLines } from "./lines.ts";

const TEXT = ["one", "two", "three", "four"].join("\n");

test("numberLines -- numbers every line from 1", () => {
  assertEquals(numberLines(TEXT), "     1: one\n     2: two\n     3: three\n     4: four");
});

test("numberLines -- keeps a range with its own numbers, clamped to the text", () => {
  assertEquals(numberLines(TEXT, { from: 2, to: 3 }), "     2: two\n     3: three");
  assertEquals(numberLines(TEXT, { from: -2, to: 1 }), "     1: one");
  assertEquals(numberLines(TEXT, { from: 4, to: 9 }), "     4: four");
});
