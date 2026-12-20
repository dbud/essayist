import { assertEquals } from "@std/assert";
import { test } from "vitest";

import type { MeasuredFragment } from "#/models/layout.ts";
import type { MarkOrdinals } from "#/models/sidenotes.ts";

import {
  computeSpanFragmentBadges,
  endingIds,
  ordinalsFor,
  spanEnds,
} from "./spanFragmentBadges.ts";

const ordinals = (entries: [string, number][]): MarkOrdinals => new Map(entries);

const frag = (
  ids: string[],
  badgeBlockKey: string,
  end: MeasuredFragment["end"] = null,
): MeasuredFragment => ({ ids, key: ids.at(0) ?? "", badgeBlockKey, lines: [], end });

test("endingIds -- a contained span keeps only the outer's end", () => {
  // "abc ^1 def ^1,2 ghi ^1" -- span 1 covers all, span 2 covers "def".
  const fragments = [frag(["1"], "p"), frag(["1", "2"], "p"), frag(["1"], "p")];
  assertEquals(endingIds(fragments), [[], ["2"], ["1"]]);
});

test("endingIds -- a multi-paragraph span badges each block", () => {
  const fragments = [frag(["1"], "p1"), frag(["1"], "p2")];
  assertEquals(endingIds(fragments), [["1"], ["1"]]);
});

test("endingIds -- partial overlap, a badge per span at its end", () => {
  // "AAAAA{1} BBB{1,2} BB{2}" within a single paragraph.
  const fragments = [frag(["1"], "p"), frag(["1", "2"], "p"), frag(["2"], "p")];
  assertEquals(endingIds(fragments), [[], ["1"], ["2"]]);
});

test("endingIds -- inner cut in first paragraph of a multi-paragraph span", () => {
  // span 1 covers two paragraphs; span 2 cuts the first.
  const fragments = [frag(["1"], "p1"), frag(["1", "2"], "p1"), frag(["1"], "p2")];
  assertEquals(endingIds(fragments), [[], ["1", "2"], ["1"]]);
});

test("endingIds -- single fragment keeps its id", () => {
  const fragments = [frag(["1"], "p")];
  assertEquals(endingIds(fragments), [["1"]]);
});

test("endingIds -- adjacent spans in the same block keep both", () => {
  // "abc{1} def{2}" -- no overlap; each ends in the same block.
  const fragments = [frag(["1"], "p"), frag(["2"], "p")];
  assertEquals(endingIds(fragments), [["1"], ["2"]]);
});

test("ordinalsFor -- drops ids without an ordinal, ascending", () => {
  assertEquals(
    ordinalsFor(
      ["x", "2", "1"],
      ordinals([
        ["1", 1],
        ["2", 2],
      ]),
    ),
    [1, 2],
  );
});

test("spanEnds -- an end per fragment where ids end and the end is measured", () => {
  const fragments = [
    frag(["1"], "p", { left: 10, top: 0 }),
    frag(["1", "2"], "p", { left: 20, top: 0 }),
    frag(["3"], "r", null),
  ];
  assertEquals(spanEnds(fragments), [{ key: "1", left: 20, top: 0, ids: ["1", "2"] }]);
});

test("computeSpanFragmentBadges -- ordinals at each end, dropping ends without marks", () => {
  const ends = [
    { key: "a", left: 20, top: 0, ids: ["2", "1"] },
    { key: "b", left: 30, top: 20, ids: ["x"] },
  ];
  const badges = computeSpanFragmentBadges(
    ends,
    ordinals([
      ["1", 1],
      ["2", 2],
    ]),
  );
  assertEquals(badges, [{ key: "a", left: 20, top: 0, ordinals: [1, 2] }]);
});
