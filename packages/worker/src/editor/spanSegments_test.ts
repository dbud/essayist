import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { segmentSpans } from "./spanSegments.ts";

test("segmentSpans -- empty input", () => {
  assertEquals(segmentSpans([]), []);
});

test("segmentSpans -- zero-length spans are dropped", () => {
  assertEquals(segmentSpans([{ offset: 5, length: 0, id: "z" }]), []);
});

test("segmentSpans -- a single span yields one segment", () => {
  assertEquals(segmentSpans([{ offset: 3, length: 4, id: "a" }]), [
    { offset: 3, length: 4, ids: ["a"] },
  ]);
});

test("segmentSpans -- two non-overlapping spans keep a gap", () => {
  const segs = segmentSpans([
    { offset: 0, length: 3, id: "a" },
    { offset: 5, length: 2, id: "b" },
  ]);
  assertEquals(segs, [
    { offset: 0, length: 3, ids: ["a"] },
    { offset: 5, length: 2, ids: ["b"] },
  ]);
});

test("segmentSpans -- adjacent spans (touching, no overlap) stay separate", () => {
  const segs = segmentSpans([
    { offset: 0, length: 3, id: "a" },
    { offset: 3, length: 2, id: "b" },
  ]);
  assertEquals(segs, [
    { offset: 0, length: 3, ids: ["a"] },
    { offset: 3, length: 2, ids: ["b"] },
  ]);
});

test("segmentSpans -- partial overlap splits into three segments", () => {
  // a: [0,5), b: [3,8) -> overlap [3,5)
  const segs = segmentSpans([
    { offset: 0, length: 5, id: "a" },
    { offset: 3, length: 5, id: "b" },
  ]);
  assertEquals(segs, [
    { offset: 0, length: 3, ids: ["a"] },
    { offset: 3, length: 2, ids: ["a", "b"] },
    { offset: 5, length: 3, ids: ["b"] },
  ]);
});

test("segmentSpans -- a fully nested span: outer first in id order", () => {
  // outer: [0,10), inner: [3,6)
  const segs = segmentSpans([
    { offset: 0, length: 10, id: "outer" },
    { offset: 3, length: 3, id: "inner" },
  ]);
  assertEquals(segs, [
    { offset: 0, length: 3, ids: ["outer"] },
    { offset: 3, length: 3, ids: ["outer", "inner"] },
    { offset: 6, length: 4, ids: ["outer"] },
  ]);
});

test("segmentSpans -- outer listed first regardless of input order", () => {
  const segs = segmentSpans([
    { offset: 3, length: 3, id: "inner" },
    { offset: 0, length: 10, id: "outer" },
  ]);
  assertEquals(segs[1].ids, ["outer", "inner"]);
});

test("segmentSpans -- two inner spans side by side under one outer", () => {
  // outer: [0,12), innerA: [2,5), innerB: [7,10)
  const segs = segmentSpans([
    { offset: 0, length: 12, id: "outer" },
    { offset: 2, length: 3, id: "a" },
    { offset: 7, length: 3, id: "b" },
  ]);
  assertEquals(segs, [
    { offset: 0, length: 2, ids: ["outer"] },
    { offset: 2, length: 3, ids: ["outer", "a"] },
    { offset: 5, length: 2, ids: ["outer"] },
    { offset: 7, length: 3, ids: ["outer", "b"] },
    { offset: 10, length: 2, ids: ["outer"] },
  ]);
});

test("segmentSpans -- three-way overlap merges all three ids", () => {
  // a: [0,8), b: [3,10), c: [5,7)
  const segs = segmentSpans([
    { offset: 0, length: 8, id: "a" },
    { offset: 3, length: 7, id: "b" },
    { offset: 5, length: 2, id: "c" },
  ]);
  assertEquals(segs, [
    { offset: 0, length: 3, ids: ["a"] },
    { offset: 3, length: 2, ids: ["a", "b"] },
    { offset: 5, length: 2, ids: ["a", "b", "c"] },
    { offset: 7, length: 1, ids: ["a", "b"] },
    { offset: 8, length: 2, ids: ["b"] },
  ]);
});

test("segmentSpans -- identical spans dedupe ids", () => {
  // Two spans over the exact same range.
  const segs = segmentSpans([
    { offset: 0, length: 4, id: "a" },
    { offset: 0, length: 4, id: "b" },
  ]);
  assertEquals(segs, [{ offset: 0, length: 4, ids: ["a", "b"] }]);
});
