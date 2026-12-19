import { assertEquals } from "@std/assert/equals";
import { assertExists } from "@std/assert/exists";
import { assertObjectMatch } from "@std/assert/object-match";
import { test } from "vitest";

import { IndexedText } from "./indexed.ts";
import { tokenDiceSimilarity, wordTokens } from "./words.ts";

// Words.windowAround -- the span of the words around a point

test("Words.windowAround -- spans the words on each side of the nearest word", () => {
  const words = new IndexedText("alpha beta gamma delta").words;
  assertEquals(words.windowAround(12, 1), [6, 22]);
  assertEquals(words.windowAround(12, 0), [11, 16]);
});

test("Words.windowAround -- spans the whole text when there are no words", () => {
  assertEquals(new IndexedText(" -- ").words.windowAround(1, 2), [0, 4]);
});

// wordTokens -- splits on non-alphanumeric, keeps offsets

test("wordTokens -- splits on punctuation and whitespace", () => {
  const tokens = wordTokens("Hello, world! 123");
  assertEquals(
    tokens.map((t) => t.text),
    ["Hello", "world", "123"],
  );
  assertEquals(tokens[0], { text: "Hello", offset: 0, endOffset: 5 });
  assertEquals(tokens[1], { text: "world", offset: 7, endOffset: 12 });
});

test("wordTokens -- underscore is a separator", () => {
  assertEquals(
    wordTokens("selected_text").map((t) => t.text),
    ["selected", "text"],
  );
});

test("wordTokens -- empty and whitespace-only yield no tokens", () => {
  assertEquals(wordTokens(""), []);
  assertEquals(wordTokens("   \n\t "), []);
});

// tokenDiceSimilarity -- multiset overlap, order-insensitive

test("tokenDiceSimilarity -- identical words score 1", () => {
  assertEquals(tokenDiceSimilarity(["a", "b", "c"], ["a", "b", "c"]), 1);
});

test("tokenDiceSimilarity -- clause reorder scores high", () => {
  // "she needed milk and eggs" -> "milk and eggs were needed"
  assertEquals(
    tokenDiceSimilarity(
      ["she", "needed", "milk", "and", "eggs"],
      ["milk", "and", "eggs", "were", "needed"],
    ),
    4 / 5, // 4 shared words (needed, milk, and, eggs) over max length 5
  );
});

test("tokenDiceSimilarity -- handles repeated words", () => {
  // "the the" vs "the" -> intersection 1, max 2 -> 0.5
  assertEquals(tokenDiceSimilarity(["the", "the"], ["the"]), 0.5);
});

test("tokenDiceSimilarity -- disjoint words score 0", () => {
  assertEquals(tokenDiceSimilarity(["a", "b"], ["c", "d"]), 0);
});

// Words.findFuzzyInTokenWindow -- word-multiset matching

test("Words.findFuzzyInTokenWindow -- exact token sequence matches", () => {
  const tt = new IndexedText("alpha beta gamma delta").words;
  const result = tt.findFuzzyInTokenWindow("beta gamma", {
    near: 8,
    withinTokens: 20,
    threshold: 0.8,
    side: "after",
  });
  assertExists(result);
  assertObjectMatch(result, { startOffset: 6, nextOffset: 17, score: 1 });
});

test("Words.findFuzzyInTokenWindow -- reorder still matches", () => {
  const tt = new IndexedText("the quick brown fox").words;
  const result = tt.findFuzzyInTokenWindow("brown quick the", {
    near: 0,
    withinTokens: 50,
    threshold: 0.8,
    side: "before",
  });
  assertExists(result);
  // all three words present (order differs) -> score 1.0
  assertEquals(result?.score, 1);
});

test("Words.findFuzzyInTokenWindow -- punctuation differences ignored", () => {
  const tt = new IndexedText("She said hello there.").words;
  const result = tt.findFuzzyInTokenWindow("She said, hello there.", {
    near: 0,
    withinTokens: 50,
    threshold: 0.8,
    side: "before",
  });
  assertExists(result);
  assertEquals(result?.score, 1);
});

test("Words.findFuzzyInTokenWindow -- nextOffset points at the next word", () => {
  // beforeContext "alpha beta " -> nextOffset should be start of "gamma"
  const text = "alpha beta gamma delta";
  const tt = new IndexedText(text).words;
  const result = tt.findFuzzyInTokenWindow("alpha beta", {
    near: 0,
    withinTokens: 50,
    threshold: 0.8,
    side: "before",
  });
  assertExists(result);
  assertEquals(result?.nextOffset, text.indexOf("gamma"));
});

test("Words.findFuzzyInTokenWindow -- below threshold returns null", () => {
  const tt = new IndexedText("hello world").words;
  const result = tt.findFuzzyInTokenWindow("xyz abc", {
    near: 0,
    withinTokens: 50,
    threshold: 0.8,
    side: "after",
  });
  assertEquals(result, null);
});

// Words.captureBeforeContext -- whole-word context before a selection

test("Words.captureBeforeContext -- empty at start of document", () => {
  const tt = new IndexedText("Hello world").words;
  assertEquals(tt.captureBeforeContext(0, 60), "");
});

test("Words.captureBeforeContext -- snaps to the word start at or before offset - span", () => {
  const content = "alpha beta gamma delta MARK";
  const tt = new IndexedText(content).words;
  const offset = content.indexOf("MARK");
  assertEquals(tt.captureBeforeContext(offset, 5), "delta ");
});

test("Words.captureBeforeContext -- larger span reaches further back", () => {
  const content = "alpha beta gamma delta MARK";
  const tt = new IndexedText(content).words;
  const offset = content.indexOf("MARK");
  assertEquals(tt.captureBeforeContext(offset, 7), "gamma delta ");
});

test("Words.captureBeforeContext -- includes a long preceding word in full (no cap)", () => {
  const content = `${"A".repeat(100)}MARK`;
  const tt = new IndexedText(content).words;
  assertEquals(tt.captureBeforeContext(100, 10), "A".repeat(100));
});

test("Words.captureBeforeContext -- near document start captures from the beginning", () => {
  const content = "hi MARK";
  const tt = new IndexedText(content).words;
  const offset = content.indexOf("MARK");
  assertEquals(tt.captureBeforeContext(offset, 60), "hi ");
});

// Words.captureAfterContext -- whole-word context after a selection

test("Words.captureAfterContext -- empty at end of document", () => {
  const tt = new IndexedText("Hello world").words;
  assertEquals(tt.captureAfterContext(11, 60), "");
});

test("Words.captureAfterContext -- snaps to the word end at or after start + span", () => {
  const content = "MARK alpha beta";
  const tt = new IndexedText(content).words;
  const start = content.indexOf("MARK") + 4;
  assertEquals(tt.captureAfterContext(start, 5), " alpha");
});

test("Words.captureAfterContext -- ends at word boundary, excludes trailing punct", () => {
  const content = "MARK First. Second.";
  const tt = new IndexedText(content).words;
  const start = content.indexOf("MARK") + 4;
  assertEquals(tt.captureAfterContext(start, 5), " First");
});

test("Words.captureAfterContext -- includes a long following word in full (no cap)", () => {
  const content = `MARK${"B".repeat(100)}`;
  const tt = new IndexedText(content).words;
  assertEquals(tt.captureAfterContext(4, 10), "B".repeat(100));
});

test("Words.captureAfterContext -- near document end captures to the end of text", () => {
  const content = "MARK end";
  const tt = new IndexedText(content).words;
  assertEquals(tt.captureAfterContext(4, 60), " end");
});
