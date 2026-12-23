import { IndexedText } from "@essayist/core";
import { signal } from "@preact/signals";
import { assertEquals } from "@std/assert";
import { afterEach, beforeEach, test, vi } from "vitest";

import { EditorSelectionModel } from "./editorSelection.ts";
import { LayoutModel } from "./layout.ts";
import { computeLineLabels, LinesModel } from "./lines.ts";
import type { Spans } from "./spans.ts";

beforeEach(() => {
  vi.stubEnv("SSR", false);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function createLines() {
  const selection = new EditorSelectionModel();
  const spans: Spans = { byId: signal(new Map()), track: () => signal(new Map()) };
  const reviewed = signal({ text: new IndexedText("one\ntwo"), marks: [] });
  const lines = new LinesModel({
    reviewed,
    spans,
    caretSpanIds: selection.spanIds,
    layout: new LayoutModel(),
  });
  return { lines, caret: selection.spanIds, active: () => [...lines.activeIds.value] };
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
  caret.value = ["L1"];
  caret.value = ["mark", "L1"];
  assertEquals(active(), ["L1"]);
  caret.value = ["L2"];
  assertEquals(active(), []);
  caret.value = ["L1"];
  assertEquals(active(), []);
});

test("computeLineLabels -- a label at the first line box of each line with rects", () => {
  const rect = (id: string, left: number, top: number) => ({
    id,
    left,
    top,
    width: 100,
    height: 20,
    order: 0,
    bandCount: 1,
  });
  const rects = [rect("L3", 50, 10), rect("L3", 0, 30), rect("L5", 0, 60)];
  const numbers = new Map([
    [3, "2"],
    [4, "2a"],
    [5, "3"],
  ]);
  assertEquals(computeLineLabels(rects, numbers), [
    { id: "L3", number: "2", left: 50, top: 10 },
    { id: "L5", number: "3", left: 0, top: 60 },
  ]);
});
