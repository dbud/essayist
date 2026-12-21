import { assertEquals } from "@std/assert";
import { test } from "vitest";

import type { SpanStart } from "./layout.ts";
import { orderMarks } from "./marks.ts";

const block = (key: string, top: number) => ({ key, top, height: 20, before: 0, after: 0 });

test("orderMarks -- by start block, top, offset and id, dropping marks without a start", () => {
  const starts = new Map<string, SpanStart>([
    ["b", { top: 10, blockKey: "p1" }],
    ["a", { top: 10, blockKey: "p1" }],
    ["c", { top: 5, blockKey: "p1" }],
    ["d", { top: 40, blockKey: "p2" }],
  ]);
  const marks = [
    { id: "d", offset: 0 },
    { id: "a", offset: 7 },
    { id: "b", offset: 3 },
    { id: "c", offset: 9 },
    { id: "unmeasured", offset: 1 },
  ];
  assertEquals(orderMarks([block("p1", 0), block("p2", 30)], starts, marks), [
    { id: "c", top: 5, blockKey: "p1" },
    { id: "b", top: 10, blockKey: "p1" },
    { id: "a", top: 10, blockKey: "p1" },
    { id: "d", top: 40, blockKey: "p2" },
  ]);
});

test("orderMarks -- block order wins over top", () => {
  const starts = new Map<string, SpanStart>([
    ["late", { top: 5, blockKey: "p2" }],
    ["early", { top: 50, blockKey: "p1" }],
  ]);
  const marks = [
    { id: "late", offset: 0 },
    { id: "early", offset: 0 },
  ];
  assertEquals(
    orderMarks([block("p1", 0), block("p2", 30)], starts, marks).map(({ id }) => id),
    ["early", "late"],
  );
});
