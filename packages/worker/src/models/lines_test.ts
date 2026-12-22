import { IndexedText } from "@essayist/core";
import { signal } from "@preact/signals";
import { assertEquals } from "@std/assert";
import { afterEach, beforeEach, test, vi } from "vitest";

import { createCaretSpanIds, getEditorSelection } from "./editorSelection.ts";
import { LayoutModel } from "./layout.ts";
import { LinesModel } from "./lines.ts";
import type { Spans } from "./spans.ts";

beforeEach(() => {
  vi.stubEnv("SSR", false);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function createLines() {
  const file = { wsId: "ws", fileId: "file", versionId: "1" };
  const caret = getEditorSelection(file).spanIds;
  caret.value = [];
  const spans: Spans = { byId: signal(new Map()), track: () => signal(new Map()) };
  const reviewed = signal({ text: new IndexedText("one\ntwo"), marks: [] });
  const lines = new LinesModel({
    reviewed,
    spans,
    caretSpanIds: createCaretSpanIds(signal(file)),
    layout: new LayoutModel(),
  });
  return { lines, caret, active: () => [...lines.activeIds.value] };
}

test("LinesModel -- a hovered line is active until the pointer leaves", () => {
  const { lines, active } = createLines();
  lines.hoveredId.value = "L1";
  assertEquals(active(), ["L1"]);
  lines.hoveredId.value = null;
  assertEquals(active(), []);
});

test("LinesModel -- a clicked line stays active until the caret leaves it", () => {
  const { lines, caret, active } = createLines();
  caret.value = ["L2"];
  lines.clickedId.value = "L1";
  caret.value = ["L2"]; // the editor publishes the old caret once more before it jumps
  caret.value = ["L1"];
  caret.value = ["mark", "L1"];
  assertEquals(active(), ["L1"]);
  caret.value = ["L2"];
  assertEquals(active(), []);
  caret.value = ["L1"];
  assertEquals(active(), []);
});
