import { assertStrictEquals } from "@std/assert";
import { test } from "vitest";

import { IndexedText } from "./indexed.ts";

test("IndexedText -- builds each index once", () => {
  const text = new IndexedText("The quick brown fox.");
  assertStrictEquals(text.lines, text.lines);
  assertStrictEquals(text.words, text.words);
});
