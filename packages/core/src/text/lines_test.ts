import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { IndexedText } from "./indexed.ts";

const TEXT = ["one", "two", "three", "four"].join("\n");
const lines = new IndexedText(TEXT).lines;

test("Lines -- counts the lines, an empty text as a single line", () => {
  assertEquals(lines.count, 4);
  assertEquals(new IndexedText("").lines.count, 1);
  assertEquals(new IndexedText("one\n").lines.count, 2);
});

test("Lines.start -- gives the offset of a line, clamped to the first and the last line", () => {
  assertEquals(lines.start(1), 0);
  assertEquals(lines.start(3), TEXT.indexOf("three"));
  assertEquals(lines.start(9), TEXT.indexOf("four"));
  assertEquals(lines.start(0), 0);
});

test("Lines.lineAt -- counts the line of an offset from 1", () => {
  assertEquals(lines.lineAt(0), 1);
  assertEquals(lines.lineAt(TEXT.indexOf("\nthree")), 2);
  assertEquals(lines.lineAt(TEXT.indexOf("three")), 3);
  assertEquals(lines.lineAt(TEXT.length), 4);
});

test("Lines.text -- gives a line without its newline, or nothing past the text", () => {
  assertEquals(lines.text(1), "one");
  assertEquals(lines.text(4), "four");
  assertEquals(lines.text(0), "");
  assertEquals(lines.text(5), "");
  assertEquals(new IndexedText("one\n").lines.text(2), "");
});

test("Lines.numbered -- numbers every line from 1", () => {
  assertEquals(lines.numbered(), "     1: one\n     2: two\n     3: three\n     4: four");
});

test("Lines.numbered -- keeps a range with its own numbers, clamped to the text", () => {
  assertEquals(lines.numbered({ from: 2, to: 3 }), "     2: two\n     3: three");
  assertEquals(lines.numbered({ from: -2, to: 1 }), "     1: one");
  assertEquals(lines.numbered({ from: 4, to: 9 }), "     4: four");
});
