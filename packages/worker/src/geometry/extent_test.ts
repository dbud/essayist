import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { coveredFraction, hull, splitByBounds, type Extent, extentOf } from "./extent.ts";

const extent = (top: number, bottom: number): Extent => ({ top, bottom });

test("extentOf -- top plus height", () => {
  assertEquals(extentOf({ top: 12, height: 30 }), { top: 12, bottom: 42 });
});

test("hull -- empty list is undefined", () => {
  assertEquals(hull([]), undefined);
});

test("hull -- covers all extents regardless of order", () => {
  assertEquals(hull([extent(50, 80), extent(10, 40), extent(30, 90)]), extent(10, 90));
});

test("hull -- a single zero-length extent is kept", () => {
  assertEquals(hull([extent(20, 20)]), extent(20, 20));
});

test("splitByBounds -- touching an edge is inside, and each part keeps the order", () => {
  const bounds = extent(100, 400);
  const items = [
    extent(0, 90),
    extent(50, 150),
    extent(100, 200),
    extent(300, 400),
    extent(350, 450),
  ];
  assertEquals(splitByBounds(items, bounds), {
    before: [extent(0, 90), extent(50, 150)],
    inside: [extent(100, 200), extent(300, 400)],
    after: [extent(350, 450)],
  });
});

test("splitByBounds -- an item past both edges is before", () => {
  assertEquals(splitByBounds([extent(50, 450)], extent(100, 400)), {
    before: [extent(50, 450)],
    inside: [],
    after: [],
  });
});

test("coveredFraction -- none, partial, full, degenerate", () => {
  assertEquals(coveredFraction(extent(0, 100), extent(200, 300)), 0);
  assertEquals(coveredFraction(extent(0, 100), extent(50, 200)), 0.5);
  assertEquals(coveredFraction(extent(0, 100), extent(-10, 200)), 1);
  assertEquals(coveredFraction(extent(20, 20), extent(0, 100)), 0);
});
