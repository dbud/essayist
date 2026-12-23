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

test("SidenotesModel -- the nearest sidenote past each viewport edge gets a ghost", () => {
  const sidenotes = createSidenotes();
  scrollTo(sidenotes, 250, 400);
  assertEquals(hiddenKeys(sidenotes), ["a", "c", "d"]);
  assertEquals(ghostKeys(sidenotes), ["a", "c"]);
});

test("SidenotesModel -- a sidenote touching a viewport edge is in view", () => {
  const sidenotes = createSidenotes();
  scrollTo(sidenotes, 0, 700);
  assertEquals(hiddenKeys(sidenotes), ["d"]);
  assertEquals(ghostKeys(sidenotes), [undefined, "d"]);
});

test("SidenotesModel -- a sidenote taller than the viewport gets only the top ghost", () => {
  const sidenotes = createSidenotes();
  sidenotes.heights.value = new Map([...sidenotes.heights.value, ["b", 500]]);
  scrollTo(sidenotes, 400, 300);
  assertEquals(ghostKeys(sidenotes), ["b", "c"]);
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

test("SidenotesModel -- until the viewport is measured, sidenotes show and have no ghosts", () => {
  const sidenotes = createSidenotes();
  assertEquals(hiddenKeys(sidenotes), []);
  assertEquals(ghostKeys(sidenotes), [undefined, undefined]);
});

test("SidenotesModel -- stacked sidenotes have no ghosts", () => {
  const sidenotes = createSidenotes();
  sidenotes.viewportWidthRem.value = 30;
  scrollTo(sidenotes, 250, 400);
  assertEquals(hiddenKeys(sidenotes), []);
  assertEquals(ghostKeys(sidenotes), [undefined, undefined]);
});

const occlusions = (sidenotes: Sidenotes) => [
  sidenotes.topGhost.value?.occlusion,
  sidenotes.bottomGhost.value?.occlusion,
];

test("SidenotesModel -- the panel spans the sidenotes in view and covers part of the top ghost", () => {
  const sidenotes = createSidenotes();
  scrollTo(sidenotes, 250, 400); // top ghost at 250-350, bottom ghost at 550-650
  assertEquals(sidenotes.panel.value, { top: 300, bottom: 400 });
  assertEquals(occlusions(sidenotes), [0.5, 0]);
});

test("SidenotesModel -- the panel reaches up to the top of the bottom ghost", () => {
  const sidenotes = createSidenotes();
  scrollTo(sidenotes, 0, 450); // bottom ghost at 350-450
  assertEquals(sidenotes.panel.value, { top: 0, bottom: 400 });
  assertEquals(occlusions(sidenotes), [undefined, 0.5]);
});

test("SidenotesModel -- with no sidenote in view, the panel is where the ghosts overlap", () => {
  const sidenotes = createSidenotes();
  scrollTo(sidenotes, 420, 160); // top ghost at 420-520, bottom ghost at 480-580
  assertEquals(sidenotes.panel.value, { top: 480, bottom: 520 });
  assertEquals(occlusions(sidenotes), [0.4, 0.4]);
});

test("SidenotesModel -- there is no panel until the viewport is measured", () => {
  const sidenotes = createSidenotes();
  assertEquals(sidenotes.panel.value, null);
});

test("SidenotesModel -- stacked sidenotes have no panel", () => {
  const sidenotes = createSidenotes();
  sidenotes.viewportWidthRem.value = 30;
  scrollTo(sidenotes, 250, 400);
  assertEquals(sidenotes.panel.value, null);
});
