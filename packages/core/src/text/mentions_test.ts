import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { type LineMention, splitLineMentions } from "./mentions.ts";

const shown = (parts: readonly (string | LineMention)[]) =>
  parts.map((part) => (typeof part === "string" ? part : `§${part.line}`)).join("");

const shownMentions = (text: string) => shown(splitLineMentions(text));

test("splitLineMentions -- turns a single line into a mention", () => {
  assertEquals(splitLineMentions("when line 31 sent me back"), [
    "when ",
    { line: 31 },
    " sent me back",
  ]);
  assertEquals(splitLineMentions("line 3"), [{ line: 3 }]);
});

test("splitLineMentions -- keeps what follows the number in the next string", () => {
  assertEquals(splitLineMentions("Does line 7’s ‘paying for it’ answer it?"), [
    "Does ",
    { line: 7 },
    "’s ‘paying for it’ answer it?",
  ]);
  assertEquals(shownMentions("line 7, where the draft is"), "§7, where the draft is");
});

test("splitLineMentions -- reads a list of lines, with its separators as strings", () => {
  assertEquals(splitLineMentions("through lines 9, 13, 15 and 19, where"), [
    "through ",
    { line: 9 },
    ", ",
    { line: 13 },
    ", ",
    { line: 15 },
    " and ",
    { line: 19 },
    ", where",
  ]);
  assertEquals(
    shownMentions("Lines 13 and 15 want drafting fast"),
    "§13 and §15 want drafting fast",
  );
  assertEquals(shownMentions("lines 5, 13, and 17"), "§5, §13, and §17");
  assertEquals(shownMentions("lines 5 or 6"), "§5 or §6");
});

test("splitLineMentions -- reads a range as two mentions", () => {
  assertEquals(splitLineMentions("lines 4–6"), [{ line: 4 }, "–", { line: 6 }]);
  assertEquals(shownMentions("lines 4-6 and 9"), "§4-§6 and §9");
  assertEquals(shownMentions("lines 4 to 6"), "§4 to §6");
});

test("splitLineMentions -- takes a single number after the singular", () => {
  assertEquals(shownMentions("line 7, 3 times"), "§7, 3 times");
  assertEquals(shownMentions("line 7 and 9 others"), "§7 and 9 others");
});

test("splitLineMentions -- leaves text without a mention as it is", () => {
  assertEquals(splitLineMentions("every line to be defensible"), ["every line to be defensible"]);
  assertEquals(splitLineMentions("the outline 3 times"), ["the outline 3 times"]);
  assertEquals(splitLineMentions("line 3a and line 0"), ["line 3a and line 0"]);
  assertEquals(splitLineMentions("the first 3 lines"), ["the first 3 lines"]);
  assertEquals(splitLineMentions(""), []);
});

test("splitLineMentions -- keeps the text between two mentions as a single string", () => {
  assertEquals(splitLineMentions("line 3 then line 4"), [{ line: 3 }, " then ", { line: 4 }]);
  assertEquals(splitLineMentions("line 3a, line 4"), ["line 3a, ", { line: 4 }]);
});
