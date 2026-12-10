import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { lineToOffset, numberLines, offsetToLine } from "./lines.ts";

const TEXT = ["one", "two", "three", "four"].join("\n");

test("numberLines -- numbers every line from 1", () => {
  assertEquals(numberLines(TEXT), "     1: one\n     2: two\n     3: three\n     4: four");
});

test("numberLines -- keeps a range with its own numbers, clamped to the text", () => {
  assertEquals(numberLines(TEXT, { from: 2, to: 3 }), "     2: two\n     3: three");
  assertEquals(numberLines(TEXT, { from: -2, to: 1 }), "     1: one");
  assertEquals(numberLines(TEXT, { from: 4, to: 9 }), "     4: four");
});

test("lineToOffset -- gives the offset of a line, or of the last line past the end", () => {
  assertEquals(lineToOffset(TEXT, 1), 0);
  assertEquals(lineToOffset(TEXT, 3), TEXT.indexOf("three"));
  assertEquals(lineToOffset(TEXT, 9), TEXT.indexOf("four"));
});

test("offsetToLine -- counts the line of an offset from 1", () => {
  assertEquals(offsetToLine(TEXT, 0), 1);
  assertEquals(offsetToLine(TEXT, TEXT.indexOf("\nthree")), 2);
  assertEquals(offsetToLine(TEXT, TEXT.indexOf("three")), 3);
  assertEquals(offsetToLine(TEXT, TEXT.length), 4);
});
