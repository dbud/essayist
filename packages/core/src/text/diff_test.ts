import { assertEquals, assertObjectMatch } from "@std/assert";
import { test } from "vitest";

import { computeDiff } from "./diff.ts";
import { IndexedText } from "./indexed.ts";

const compute = (before: string, after: string) =>
  computeDiff(new IndexedText(before), new IndexedText(after));

test("DiffTokens -- leading whitespace, then each run of non-whitespace with the whitespace after it", () => {
  const tokens = new IndexedText("  Hello, world!\n\nBye").diffTokens;
  const texts = Array.from({ length: tokens.count }, (_, i) => tokens.text(i));
  assertEquals(texts, ["  ", "Hello, ", "world!\n\n", "Bye"]);
  assertEquals(tokens.start(tokens.count), 20);
});

test("DiffTokens -- an empty text has no tokens", () => {
  const tokens = new IndexedText("").diffTokens;
  assertEquals(tokens.count, 0);
  assertEquals(tokens.start(0), 0);
});

test("computeDiff -- identical content produces no hunks", () => {
  assertEquals(compute("hello world", "hello world"), []);
});

test("computeDiff -- empty old content produces single insert hunk", () => {
  assertEquals(compute("", "hello world"), [
    {
      type: "insert",
      oldStart: 0,
      oldEnd: 0,
      newStart: 0,
      newEnd: 11,
      minOldStart: 0,
      maxOldStart: 0,
      oldText: "",
      newText: "hello world",
    },
  ]);
});

test("computeDiff -- empty new content produces single delete hunk", () => {
  assertEquals(compute("hello world", ""), [
    {
      type: "delete",
      oldStart: 0,
      oldEnd: 11,
      newStart: 0,
      newEnd: 0,
      minOldStart: 0,
      maxOldStart: 0,
      oldText: "hello world",
      newText: "",
    },
  ]);
});

test("computeDiff -- both empty produces no hunks", () => {
  assertEquals(compute("", ""), []);
});

test("computeDiff -- single word replaced", () => {
  const result = compute("The quick brown fox", "The slow brown fox");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "replace",
    oldText: "quick",
    newText: "slow",
  });
});

test("computeDiff -- single word inserted", () => {
  const result = compute("The brown fox", "The quick brown fox");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "insert",
    oldText: "",
    newText: "quick ",
  });
});

test("computeDiff -- single word deleted", () => {
  const result = compute("The quick brown fox", "The brown fox");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "delete",
    oldText: "quick ",
    newText: "",
  });
});

test("computeDiff -- two separate changes", () => {
  const result = compute("Alpha Beta Gamma Delta", "Alpha Modified Gamma Altered");
  assertEquals(result.length, 2);
  assertObjectMatch(result[0], {
    type: "replace",
    oldText: "Beta",
    newText: "Modified",
  });
  assertObjectMatch(result[1], {
    type: "replace",
    oldText: "Delta",
    newText: "Altered",
  });
});

test("computeDiff -- change at beginning", () => {
  const result = compute("Hello world", "Goodbye world");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "replace",
    oldText: "Hello",
    newText: "Goodbye",
  });
});

test("computeDiff -- prose: one word changed in paragraph", () => {
  const oldContent = "The art of writing requires patience and dedication.";
  const newContent = "The art of writing requires patience and commitment.";
  const result = compute(oldContent, newContent);
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "replace",
    oldText: "dedication",
    newText: "commitment",
  });
});

test("computeDiff -- prose: word inserted in paragraph", () => {
  const oldContent = "Writing requires dedication.";
  const newContent = "Writing truly requires dedication.";
  const result = compute(oldContent, newContent);
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "insert",
    newText: "truly ",
  });
});

// Repeated `sentence. ` token: the linear-space Myers matches the second occurrence, so the deleted
// / inserted text is "sentence. Second " (a valid minimal edit, and the same on the JS and WASM
// cores).
test("computeDiff -- prose: sentence deleted", () => {
  const oldContent = "First sentence. Second sentence. Third sentence.";
  const newContent = "First sentence. Third sentence.";
  const result = compute(oldContent, newContent);
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "delete",
    oldText: "Second sentence. ",
  });
});

test("computeDiff -- prose: sentence inserted", () => {
  const oldContent = "First sentence. Third sentence.";
  const newContent = "First sentence. Second sentence. Third sentence.";
  const result = compute(oldContent, newContent);
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "insert",
    newText: "Second sentence. ",
  });
});

test("computeDiff -- prose: multiple paragraph changes", () => {
  const result = compute(
    `The first paragraph is about writing.
The second paragraph is about editing.
The third paragraph is about publishing.`,
    `The first paragraph is about writing.
The second paragraph is about revising.
The third paragraph is about publishing.`,
  );
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "replace",
    oldText: "edit",
    newText: "revis",
  });
});

test("computeDiff -- a hunk leaves out the punctuation both sides share", () => {
  const result = compute("Hello, world!", "Hello, universe!");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    oldText: "world",
    newText: "universe",
  });
});

test("computeDiff -- text appended to the last word is a pure insert", () => {
  assertEquals(compute("can run.", "can run.\n\nMore."), [
    {
      type: "insert",
      oldStart: 8,
      oldEnd: 8,
      newStart: 8,
      newEnd: 15,
      minOldStart: 7,
      maxOldStart: 8,
      oldText: "",
      newText: "\n\nMore.",
    },
  ]);
});

test("computeDiff -- multiple spaces between words", () => {
  const result = compute("Hello  world", "Hello  universe");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    oldText: "world",
    newText: "universe",
  });
});

test("computeDiff -- newlines are preserved in tokens", () => {
  const result = compute("Line one.\nLine two.", "Line one.\nLine three.");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    oldText: "wo",
    newText: "hree",
  });
});

test("computeDiff -- completely different content", () => {
  const result = compute("abc def", "xyz uvw");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "replace",
    oldText: "abc def",
    newText: "xyz uvw",
  });
});

test("computeDiff -- single character difference", () => {
  const result = compute("cat", "car");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "replace",
    oldText: "t",
    newText: "r",
  });
});

test("computeDiff -- long prose with single word change", () => {
  const result = compute(
    "The art of writing is a craft that has been practiced for thousands of years evolving from ancient cave paintings to digital documents we create today At its core writing is about communication the transfer of ideas emotions and knowledge from one mind to another across time and space",
    "The art of writing is a craft that has been practiced for thousands of years evolving from ancient cave paintings to digital documents we create today At its core writing is about communication the transfer of ideas feelings and knowledge from one mind to another across time and space",
  );
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "replace",
    oldText: "emotion",
    newText: "feeling",
  });
});

test("computeDiff -- change hunk has correct offsets", () => {
  assertEquals(compute("The quick brown fox", "The slow brown fox"), [
    {
      type: "replace",
      oldStart: 4,
      oldEnd: 9,
      newStart: 4,
      newEnd: 8,
      minOldStart: 4,
      maxOldStart: 4,
      oldText: "quick",
      newText: "slow",
    },
  ]);
});

test("computeDiff -- delete hunk has correct offsets", () => {
  assertEquals(compute("The quick brown fox", "The brown fox"), [
    {
      type: "delete",
      oldStart: 4,
      oldEnd: 10,
      newStart: 4,
      newEnd: 4,
      minOldStart: 3,
      maxOldStart: 4,
      oldText: "quick ",
      newText: "",
    },
  ]);
});

test("computeDiff -- insert hunk has correct offsets", () => {
  const result = compute("The brown fox", "The quick brown fox");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], {
    type: "insert",
    oldStart: 4,
    oldEnd: 4,
    newStart: 4,
    newEnd: 10,
    oldText: "",
    newText: "quick ",
  });
});

test("computeDiff -- insert at the start has correct offsets", () => {
  assertEquals(compute("brown fox", "The brown fox"), [
    {
      type: "insert",
      oldStart: 0,
      oldEnd: 0,
      newStart: 0,
      newEnd: 4,
      minOldStart: 0,
      maxOldStart: 0,
      oldText: "",
      newText: "The ",
    },
  ]);
});

test("computeDiff -- insert at the end has correct offsets", () => {
  assertEquals(compute("The brown ", "The brown fox"), [
    {
      type: "insert",
      oldStart: 10,
      oldEnd: 10,
      newStart: 10,
      newEnd: 13,
      minOldStart: 10,
      maxOldStart: 10,
      oldText: "",
      newText: "fox",
    },
  ]);
});

test("computeDiff -- two changes have correct offsets", () => {
  const result = compute("Alpha Beta Gamma Delta", "Alpha Modified Gamma Altered");
  assertEquals(result, [
    {
      type: "replace",
      oldStart: 6,
      oldEnd: 10,
      newStart: 6,
      newEnd: 14,
      minOldStart: 6,
      maxOldStart: 6,
      oldText: "Beta",
      newText: "Modified",
    },
    {
      type: "replace",
      oldStart: 17,
      oldEnd: 22,
      newStart: 21,
      newEnd: 28,
      minOldStart: 17,
      maxOldStart: 17,
      oldText: "Delta",
      newText: "Altered",
    },
  ]);
});

test("computeDiff -- an insert in repeated text can slide across the repeats", () => {
  const result = compute("a b c", "a b b c");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { type: "insert", oldStart: 4, minOldStart: 1, maxOldStart: 4 });
});

test("computeDiff -- a delete in repeated text can slide across the repeats", () => {
  const result = compute("a b b c", "a b c");
  assertEquals(result.length, 1);
  assertObjectMatch(result[0], { type: "delete", oldStart: 4, minOldStart: 1, maxOldStart: 4 });
});

test("computeDiff -- a hunk slides no further than the hunk next to it", () => {
  const result = compute("b a ", " b b a a");
  assertEquals(result.length, 3);
  assertObjectMatch(result[0], { newText: " ", minOldStart: 0, maxOldStart: 0 });
  assertObjectMatch(result[1], { newText: "b ", oldStart: 2, minOldStart: 0, maxOldStart: 2 });
});
