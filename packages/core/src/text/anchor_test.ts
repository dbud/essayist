import { assertEquals } from "@std/assert";
import { Option } from "effect";
import { test } from "vitest";

import { anchorLines, anchorText } from "./anchor.ts";
import { IndexedText } from "./indexed.ts";

const offsetOf = (content: string, find: { selectedText: string; line?: number }) =>
  Option.map(anchorText(new IndexedText(content), find), ({ offset }) => offset);

test("anchorText -- finds the text with the words around it", () => {
  assertEquals(
    anchorText(new IndexedText("The quick brown fox jumps."), { selectedText: "quick brown" }),
    Option.some({
      selectedText: "quick brown",
      offset: 4,
      length: 11,
      beforeContext: "The ",
      afterContext: " fox jumps.",
    }),
  );
});

test("anchorText -- text that is not there has no anchor", () => {
  assertEquals(offsetOf("hello world", { selectedText: "nonexistent" }), Option.none());
});

test("anchorText -- a line picks the copy near it", () => {
  const content = "The cat sat on\nthe cat mat.";
  assertEquals(offsetOf(content, { selectedText: "cat" }), Option.some(4));
  assertEquals(offsetOf(content, { selectedText: "cat", line: 2 }), Option.some(19));
});

test("anchorText -- a line past the last line searches from the last line", () => {
  assertEquals(offsetOf("hello", { selectedText: "hello", line: 99 }), Option.some(0));
});

const lineTexts = (content: string, lines: number[]) =>
  Array.from(anchorLines(new IndexedText(content), lines), ([line, { selectedText }]) => [
    line,
    selectedText,
  ]);

test("anchorLines -- anchors a line on its text, with the words around it", () => {
  const content = "First line here.\nSecond line, which is longer.\nThird.";
  assertEquals(
    anchorLines(new IndexedText(content), [2]),
    new Map([
      [
        2,
        {
          selectedText: "Second line, which is longer.",
          offset: 17,
          length: 29,
          beforeContext: "First line here.\n",
          afterContext: "\nThird.",
        },
      ],
    ]),
  );
});

test("anchorLines -- anchors the whole line, markdown included", () => {
  assertEquals(lineTexts("## A heading\n- an item", [1, 2]), [
    [1, "## A heading"],
    [2, "- an item"],
  ]);
});

test("anchorLines -- gives no anchor to blank lines and lines past the end", () => {
  assertEquals(lineTexts("one\n\n   \nfour", [0, 2, 3, 4, 5]), [[4, "four"]]);
});
