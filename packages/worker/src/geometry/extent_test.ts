import { assertEquals } from "@std/assert";
import { test } from "vitest";

import {
  coveredFraction,
  firstAfterEdge,
  hull,
  lastBeforeEdge,
  outsideOf,
  type Extent,
  extentOf,
} from "./extent.ts";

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

test("firstAfterEdge -- strictly past the edge", () => {
  const extents = [extent(0, 40), extent(50, 120)];
  assertEquals(
    firstAfterEdge(extents, (s) => s, 40),
    extent(50, 120),
  );
  assertEquals(
    firstAfterEdge(extents, (s) => s, 39),
    extent(0, 40),
  );
  assertEquals(
    firstAfterEdge(extents, (s) => s, 120),
    undefined,
  );
});

test("lastBeforeEdge -- strictly before the edge", () => {
  const extents = [extent(0, 40), extent(50, 120)];
  assertEquals(
    lastBeforeEdge(extents, (s) => s, 50),
    extent(0, 40),
  );
  assertEquals(
    lastBeforeEdge(extents, (s) => s, 51),
    extent(50, 120),
  );
  assertEquals(
    lastBeforeEdge(extents, (s) => s, 0),
    undefined,
  );
});

test("outsideOf -- boundary alignment counts as inside", () => {
  const window = extent(100, 400);
  assertEquals(outsideOf(extent(100, 400), window), false);
  assertEquals(outsideOf(extent(99, 400), window), true);
  assertEquals(outsideOf(extent(100, 401), window), true);
});

test("coveredFraction -- none, partial, full, degenerate", () => {
  assertEquals(coveredFraction(extent(0, 100), extent(200, 300)), 0);
  assertEquals(coveredFraction(extent(0, 100), extent(50, 200)), 0.5);
  assertEquals(coveredFraction(extent(0, 100), extent(-10, 200)), 1);
  assertEquals(coveredFraction(extent(20, 20), extent(0, 100)), 0);
});
