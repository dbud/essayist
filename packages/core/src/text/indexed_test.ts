import { assertEquals, assertStrictEquals } from "@std/assert";
import { test } from "vitest";

import { demoFiles } from "#/demo.ts";

import { IndexedText } from "./indexed.ts";

test("IndexedText -- builds each index once", () => {
  const text = new IndexedText("The quick brown fox.");
  assertStrictEquals(text.lines, text.lines);
  assertStrictEquals(text.words, text.words);
  assertStrictEquals(text.diffTokens, text.diffTokens);
});

test("IndexedText.diffIdsOf -- gives a token the same id in every text diffed against it", () => {
  const old = new IndexedText("the cat sat");
  const edited = new IndexedText("the dog sat");
  assertEquals(Array.from(old.diffIdsOf(old)), [0, 1, 2]);
  assertEquals(Array.from(old.diffIdsOf(edited)), [0, 3, 2]);
  assertStrictEquals(old.diffIdsOf(edited), old.diffIdsOf(edited));
});

// IndexedText.join -- the indexes of the parts, joined, equal the indexes of the whole

// Equal token texts get equal ids from a single vocabulary.
const BASELINE = new IndexedText("");

/** Every index of `text`, read through its methods, and its diff ids. */
function indexesOf(text: IndexedText) {
  const { lines, words, diffTokens } = text;
  return {
    text: text.text,
    lines: Array.from({ length: lines.count }, (_, i) => lines.start(i + 1)),
    // `windowAround(offset, 0)` gives the word nearest `offset`, and each word is nearest its
    // start.
    words: Array.from({ length: text.text.length + 1 }, (_, offset) =>
      words.windowAround(offset, 0),
    ),
    diffTokens: Array.from({ length: diffTokens.count + 1 }, (_, i) => diffTokens.start(i)),
    diffIds: Array.from(BASELINE.diffIdsOf(text)),
  };
}

const join = (parts: readonly string[]) =>
  IndexedText.join(parts.map((part) => new IndexedText(part)));

const SAMPLES = [
  "",
  " ",
  "a",
  "ab cd",
  "  lead",
  "trail  ",
  "a\n\nb",
  "\n\n",
  "x\n  indented\n",
  "one,two",
  "no\u00a0break",
  "tab\there",
  "\u00e9\u{1d538}b c",
];

test("IndexedText.join -- every split of a text into three parts gives its indexes", () => {
  for (const sample of SAMPLES) {
    const whole = indexesOf(new IndexedText(sample));
    // Splits fall between code points, never inside a surrogate pair.
    const cuts = [0];
    for (const char of sample) cuts.push(cuts[cuts.length - 1] + char.length);
    for (const i of cuts) {
      for (const j of cuts.filter((cut) => cut >= i)) {
        const parts = [sample.slice(0, i), sample.slice(i, j), sample.slice(j)];
        assertEquals(indexesOf(join(parts)), whole, JSON.stringify(parts));
      }
    }
  }
});

test("IndexedText.join -- blocks with separators give the indexes of the essay", () => {
  const essay = demoFiles["essay.md"];
  const separator = new IndexedText("\n\n");
  const blocks = essay.split("\n\n").map((block) => new IndexedText(block));
  const parts = blocks.flatMap((block, i) => (i === 0 ? [block] : [separator, block]));
  assertEquals(indexesOf(IndexedText.join(parts)), indexesOf(new IndexedText(essay)));
});

test("IndexedText.join -- joins joined texts", () => {
  const nested = IndexedText.join([join(["one tw", "o\n"]), join(["", "  three"]), join([])]);
  assertEquals(indexesOf(nested), indexesOf(new IndexedText("one two\n  three")));
});

// IndexedText.findExactNear -- exact match nearest to a point

test("IndexedText.findExactNear -- match nearest to a point", () => {
  const text = new IndexedText("hello world");
  assertEquals(text.findExactNear("world", 6), 6);
});

test("IndexedText.findExactNear -- offset is relative to full text", () => {
  const text = new IndexedText("xxx hello world");
  assertEquals(text.findExactNear("hello", 8), 4);
});

test("IndexedText.findExactNear -- near start clamps to 0", () => {
  const text = new IndexedText("hello world");
  assertEquals(text.findExactNear("hello", 0), 0);
});

test("IndexedText.findExactNear -- near end clamps to text length", () => {
  const text = new IndexedText("hello world");
  assertEquals(text.findExactNear("world", 11), 6);
});

test("IndexedText.findExactNear -- pattern longer than text returns null", () => {
  const text = new IndexedText("hello world");
  assertEquals(text.findExactNear("hello world!", 0), null);
});

test("IndexedText.findExactNear -- empty text returns null", () => {
  const text = new IndexedText("");
  assertEquals(text.findExactNear("hello", 0), null);
});

test("IndexedText.findExactNear -- no exact occurrence returns null", () => {
  // "hallo" is not in the text; with exact-only matching this returns null (a near-match is
  // resolved later via context anchoring, not here).
  const text = new IndexedText("hello world goodbye");
  assertEquals(text.findExactNear("hallo", 3), null);
});

test("IndexedText.findExactNear -- finds near known position after edit", () => {
  const text = new IndexedText("The quick brown fox jumps over the lazy cat.");
  assertEquals(text.findExactNear("lazy", 35), 35);
});

test("IndexedText.findExactNear -- nearest occurrence wins over leftmost", () => {
  // Repeated text: nearest occurrence to the center wins, not the leftmost.
  const text = new IndexedText("foo bar foo bar");
  assertEquals(text.findExactNear("foo", 10), 8);
  // No occurrence anywhere.
  const other = new IndexedText("hello world");
  assertEquals(other.findExactNear("missing", 0), null);
});

test("IndexedText.findExactNear -- the earlier copy wins a tie", () => {
  const text = new IndexedText("ab--ab");
  assertEquals(text.findExactNear("ab", 2), 0);
  assertEquals(text.findExactNear("ab", 3), 4);
});

test("IndexedText.findExactNear -- an empty pattern is found at near", () => {
  assertEquals(new IndexedText("hello").findExactNear("", 2), 2);
  assertEquals(new IndexedText("hello").findExactNear("", 9), 5);
});

test("IndexedText.findExactNear -- withinChars bounds the search", () => {
  const text = new IndexedText("hello world");
  // "world" (5 chars) at offset 6 ends at 11, beyond [6 - 3, 6 + 3) = [3, 9).
  assertEquals(text.findExactNear("world", 6, 3), null);
  // With a larger radius it's found.
  assertEquals(text.findExactNear("world", 6, 5), 6);
});

// IndexedText.findExactInTokenWindow -- exact match within a token window

test("IndexedText.findExactInTokenWindow -- match within the window", () => {
  const text = new IndexedText("alpha beta gamma delta");
  assertEquals(text.findExactInTokenWindow("beta", { near: 6, withinTokens: 1 }), 6);
});

test("IndexedText.findExactInTokenWindow -- outside the window returns null", () => {
  // "hello" sits at offset 0, but the window around near=10 (in "world") covers only the "world"
  // token, so "hello" is out of range.
  const text = new IndexedText("hello world");
  assertEquals(text.findExactInTokenWindow("hello", { near: 10, withinTokens: 0 }), null);
});
