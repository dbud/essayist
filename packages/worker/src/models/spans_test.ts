import { IndexedText } from "@essayist/core";
import { signal } from "@preact/signals";
import { assertEquals } from "@std/assert";
import { test } from "vitest";

import type { FileContents } from "./fileContents.ts";
import { type SpanAnchors, SpansModel } from "./spans.ts";

const anchor = (offset: number, selectedText: string) => ({
  offset,
  length: selectedText.length,
  selectedText,
  beforeContext: "",
  afterContext: "",
});

test("track -- returns the spans of its own anchors, and byId has them all", () => {
  const text = new IndexedText("one two three");
  const file = { version: signal({}), markdown: signal(text) };
  const fileContents = { current: signal(file) } as unknown as FileContents;
  const spans = new SpansModel({ fileContents, reviewed: signal({ text }) });

  const marks = signal<SpanAnchors>(new Map([["a", anchor(0, "one")]]));
  const markSpans = spans.track(marks);
  const lineSpans = spans.track(signal<SpanAnchors>(new Map([["L1", anchor(0, text.text)]])));

  assertEquals([...markSpans.value.keys()], ["a"]);
  assertEquals([...lineSpans.value.keys()], ["L1"]);
  assertEquals([...spans.byId.value.keys()], ["a", "L1"]);

  marks.value = new Map([["b", anchor(4, "two")]]);
  assertEquals(markSpans.value, new Map([["b", { offset: 4, length: 3, status: "found" }]]));
});
