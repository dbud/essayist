import { signal } from "@preact/signals";
import { assertEquals } from "@std/assert";
import { test } from "vitest";

import type { Layout, MeasuredBlock } from "./layout.ts";
import { type Marks, orderMarks } from "./marks.ts";
import { type Sidenotes, SidenotesModel } from "./sidenotes.ts";

// Marks `a` to `d` at 0, 300, 600 and 900 in a single block, with measured sidenotes 100 high.
function createSidenotes() {
  const ids = ["a", "b", "c", "d"];
  const blocks: MeasuredBlock[] = [{ key: "p", top: 0, height: 1000, before: 0, after: 0 }];
  const starts = new Map(ids.map((id, i) => [id, { top: 300 * i, blockKey: "p" }]));
  const marks = {
    all: signal(ids.map((id) => ({ id }))),
    readingOrder: signal(
      orderMarks(
        blocks,
        starts,
        ids.map((id, i) => ({ id, offset: 10 * i })),
      ),
    ),
    ordinals: signal(new Map(ids.map((id, i) => [id, i + 1]))),
    activeMarkIds: signal(new Set()),
    colorById: signal(new Map()),
  } as unknown as Marks;
  const layout = { blocks: signal(blocks) } as unknown as Layout;
  const sidenotes = new SidenotesModel({ marks, layout });
  sidenotes.heights.value = new Map(ids.map((id) => [id, 100]));
  sidenotes.viewportWidthRem.value = 80;
  return sidenotes;
}

function scrollTo(sidenotes: Sidenotes, top: number, height: number) {
  sidenotes.scrollTop.value = top;
  sidenotes.viewportHeight.value = height;
}

const hiddenKeys = (sidenotes: Sidenotes) =>
  sidenotes.views.value.filter(({ hidden }) => hidden).map(({ key }) => key);

const ghostKeys = (sidenotes: Sidenotes) => [
  sidenotes.topGhost.value?.entry.mark.id,
  sidenotes.bottomGhost.value?.entry.mark.id,
];

const occlusions = (sidenotes: Sidenotes) => [
  sidenotes.topGhost.value?.occlusion,
  sidenotes.bottomGhost.value?.occlusion,
];

test("SidenotesModel -- sidenotes past the viewport are hidden, with ghosts and a panel", () => {
  const sidenotes = createSidenotes();
  scrollTo(sidenotes, 250, 400); // top ghost at 250-350, bottom ghost at 550-650
  assertEquals(hiddenKeys(sidenotes), ["a", "c", "d"]);
  assertEquals(ghostKeys(sidenotes), ["a", "c"]);
  assertEquals(sidenotes.panel.value, { top: 300, bottom: 400 });
  assertEquals(occlusions(sidenotes), [0.5, 0]);
});

test("SidenotesModel -- unmeasured sidenotes are hidden and skipped for the ghosts", () => {
  const sidenotes = createSidenotes();
  sidenotes.heights.value = new Map([
    ["a", 100],
    ["b", 100],
    ["d", 100],
  ]);
  scrollTo(sidenotes, 0, 450);
  assertEquals(hiddenKeys(sidenotes), ["c", "d"]);
  assertEquals(ghostKeys(sidenotes), [undefined, "d"]);
});

test("SidenotesModel -- until the viewport is measured, sidenotes show, with no ghosts or panel", () => {
  const sidenotes = createSidenotes();
  assertEquals(hiddenKeys(sidenotes), []);
  assertEquals(ghostKeys(sidenotes), [undefined, undefined]);
  assertEquals(sidenotes.panel.value, null);
});

test("SidenotesModel -- stacked sidenotes have no ghosts or panel", () => {
  const sidenotes = createSidenotes();
  sidenotes.viewportWidthRem.value = 30;
  scrollTo(sidenotes, 250, 400);
  assertEquals(hiddenKeys(sidenotes), []);
  assertEquals(ghostKeys(sidenotes), [undefined, undefined]);
  assertEquals(sidenotes.panel.value, null);
});

test("SidenotesModel -- the bottom is the bottom of the lowest sidenote", () => {
  const sidenotes = createSidenotes();
  assertEquals(sidenotes.bottom.value, 1000);
});
