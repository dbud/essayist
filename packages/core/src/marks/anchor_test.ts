import { assertEquals } from "@std/assert";
import { Option } from "effect";
import { test } from "vitest";

import { TokenizedText } from "#/text/tokenized.ts";

import { anchorText } from "./anchor.ts";

const offsetOf = (content: string, find: { selectedText: string; line?: number }) =>
  Option.map(anchorText(new TokenizedText(content), find), ({ offset }) => offset);

test("anchorText -- finds the text with the words around it", () => {
  assertEquals(
    anchorText(new TokenizedText("The quick brown fox jumps."), { selectedText: "quick brown" }),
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
