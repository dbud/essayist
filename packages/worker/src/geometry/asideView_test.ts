import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { asideView } from "./asideView.ts";
import type { Extent } from "./extent.ts";

const extent = (top: number, bottom: number): Extent => ({ top, bottom });

// Sidenotes 100 high at 0, 300, 600 and 900.
const sidenotes = [0, 300, 600, 900].map((top) => extent(top, top + 100));
const [a, b, c, d] = sidenotes;

test("asideView -- the nearest sidenote past each edge is pinned to it", () => {
  assertEquals(asideView(sidenotes, extent(250, 650)), {
    inside: [b],
    pinned: {
      top: { sidenote: a, extent: extent(250, 350), occlusion: 0.5 },
      bottom: { sidenote: c, extent: extent(550, 650), occlusion: 0 },
    },
    panel: extent(300, 400),
  });
});

test("asideView -- a sidenote touching an edge is inside", () => {
  const view = asideView(sidenotes, extent(0, 700));
  assertEquals(view.inside, [a, b, c]);
  assertEquals(view.pinned.top, null);
  assertEquals(view.pinned.bottom?.sidenote, d);
});

test("asideView -- a sidenote taller than the viewport is pinned to the top only", () => {
  const tall = extent(300, 800);
  const below = extent(810, 910);
  const view = asideView([a, tall, below], extent(400, 700));
  assertEquals(view.pinned.top?.sidenote, tall);
  assertEquals(view.pinned.bottom?.sidenote, below);
});

test("asideView -- the panel reaches up to the top of the bottom pinned sidenote", () => {
  const view = asideView(sidenotes, extent(0, 450));
  assertEquals(view.panel, extent(0, 400));
  assertEquals(view.pinned.bottom?.occlusion, 0.5);
});

test("asideView -- with no sidenote inside, the panel is where the pinned ones overlap", () => {
  const view = asideView(sidenotes, extent(420, 580));
  assertEquals(view.panel, extent(480, 520));
  assertEquals(view.pinned.top?.occlusion, 0.4);
  assertEquals(view.pinned.bottom?.occlusion, 0.4);
});

test("asideView -- with no sidenote inside, there is no panel unless the pinned ones overlap", () => {
  const apart = asideView(sidenotes, extent(420, 680));
  assertEquals(apart.panel, null);
  assertEquals(apart.pinned.top?.occlusion, 0);
  assertEquals(apart.pinned.bottom?.occlusion, 0);
  const single = asideView(sidenotes, extent(1050, 1250));
  assertEquals(single.pinned.top?.sidenote, d);
  assertEquals(single.pinned.bottom, null);
  assertEquals(single.panel, null);
});
