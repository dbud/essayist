import { assertEquals } from "@std/assert";
import { test } from "vitest";

import type { SpanStart } from "#/models/layout.ts";

import { pairMarks, SidenoteLayout, type Measured } from "./sidenoteLayout.ts";

const measured = (
  blocks: [string, number, number, number, number?][],
  marks: [string, number, number][],
  sidenotes: [string, number][],
  blocksByMarkId: Record<string, string>,
): Measured => {
  const starts = new Map(
    marks.flatMap(([id, top]): [string, SpanStart][] => {
      const blockKey = blocksByMarkId[id];
      return blockKey === undefined ? [] : [[id, { top, blockKey }]];
    }),
  );
  const measuredBlocks = blocks
    .map(([key, top, height, before, after = 0]) => ({ key, top, height, before, after }))
    .toSorted((a, b) => a.top - b.top);
  return {
    ...pairMarks(
      measuredBlocks,
      starts,
      marks.map(([id, , offset]) => ({ id, offset })),
    ),
    sidenotes: sidenotes.map(([id, height]) => ({ id, height })),
  };
};

const reflowed = (input: Measured): SidenoteLayout => new SidenoteLayout(input);

test("reflow -- pushes blocks so first marks meet their stacked notes", () => {
  const out = reflowed(
    measured(
      [
        ["p1", 0, 20, 0],
        ["p2", 32, 20, 0],
        ["p3", 400, 20, 0],
      ],
      [
        ["m1", 0, 0],
        ["m2", 32, 1],
        ["m3", 400, 2],
      ],
      [
        ["m1", 60],
        ["m2", 90],
        ["m3", 60],
      ],
      { m1: "p1", m2: "p2", m3: "p3" },
    ),
  );
  assertEquals(out.margins, new Map([["p1", { before: 0, after: 36 }]]));
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 0],
      ["m2", 68],
      ["m3", 436],
    ]),
  );
});

test("reflow -- notes stack inside a block when its marks are close", () => {
  const out = reflowed(
    measured(
      [["p", 0, 100, 0]],
      [
        ["m1", 0, 0],
        ["m2", 30, 1],
      ],
      [
        ["m1", 60],
        ["m2", 10],
      ],
      { m1: "p", m2: "p" },
    ),
  );
  assertEquals(out.margins, new Map());
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 0],
      ["m2", 68],
    ]),
  );
});

test("reflow -- inherited ceilings chain pushes to later blocks", () => {
  const out = reflowed(
    measured(
      [
        ["p1", 0, 20, 0],
        ["p2", 195, 10, 0],
        ["p3", 210, 10, 0],
      ],
      [
        ["m1", 0, 0],
        ["m2", 195, 1],
        ["m3", 210, 2],
      ],
      [
        ["m1", 200],
        ["m2", 10],
        ["m3", 10],
      ],
      { m1: "p1", m2: "p2", m3: "p3" },
    ),
  );
  assertEquals(
    out.margins,
    new Map([
      ["p1", { before: 0, after: 13 }],
      ["p2", { before: 0, after: 3 }],
    ]),
  );
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 0],
      ["m2", 208],
      ["m3", 226],
    ]),
  );
});

test("reflow -- blocks without marks keep margin 0 and leave the cursor be", () => {
  const out = reflowed(
    measured(
      [
        ["p1", 0, 10, 0],
        ["p2", 30, 10, 0],
        ["p3", 60, 10, 0],
      ],
      [
        ["m1", 0, 0],
        ["m2", 60, 1],
      ],
      [
        ["m1", 10],
        ["m2", 10],
      ],
      { m1: "p1", m2: "p3" },
    ),
  );
  assertEquals(out.margins, new Map());
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 0],
      ["m2", 60],
    ]),
  );
});

test("reflow -- marks without measured sidenotes are skipped", () => {
  const out = reflowed(
    measured(
      [["p", 0, 100, 0]],
      [
        ["m1", 0, 0],
        ["m2", 30, 1],
        ["m3", 62, 2],
      ],
      [
        ["m1", 60],
        ["m3", 10],
      ],
      { m1: "p", m2: "p", m3: "p" },
    ),
  );
  assertEquals(out.margins, new Map());
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 0],
      ["m3", 68],
    ]),
  );
});

test("reflow -- reproduces its output from the settled state", () => {
  const first = reflowed(
    measured(
      [
        ["p1", 0, 20, 0],
        ["p2", 32, 20, 0],
        ["p3", 400, 20, 0],
      ],
      [
        ["m1", 0, 0],
        ["m2", 32, 1],
        ["m3", 400, 2],
      ],
      [
        ["m1", 60],
        ["m2", 60],
        ["m3", 60],
      ],
      { m1: "p1", m2: "p2", m3: "p3" },
    ),
  );
  // The applier wrote p1's tail spacer: the next measurement sees p1 grown and p2/p3 pushed with
  // it, and the written spacer as its input.
  const settled = reflowed(
    measured(
      [
        ["p1", 0, 56, 0, 36],
        ["p2", 68, 20, 0],
        ["p3", 436, 20, 0],
      ],
      [
        ["m1", 0, 0],
        ["m2", 68, 1],
        ["m3", 436, 2],
      ],
      [
        ["m1", 60],
        ["m2", 60],
        ["m3", 60],
      ],
      { m1: "p1", m2: "p2", m3: "p3" },
    ),
  );
  assertEquals(settled.margins, first.margins);
  assertEquals(settled.sidenoteTops, first.sidenoteTops);
});

test("reflow -- unsorted blocks and marks order regardless of input order", () => {
  const out = reflowed(
    measured(
      [
        ["p3", 400, 20, 0],
        ["p1", 0, 20, 0],
        ["p2", 32, 20, 0],
      ],
      [
        ["m3", 400, 9],
        ["m1", 0, 3],
        ["m2", 32, 7],
      ],
      [
        ["m1", 60],
        ["m2", 90],
        ["m3", 60],
      ],
      { m1: "p1", m2: "p2", m3: "p3" },
    ),
  );
  assertEquals(out.margins, new Map([["p1", { before: 0, after: 36 }]]));
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 0],
      ["m2", 68],
      ["m3", 436],
    ]),
  );
});

test("reflow -- unpaired marks are skipped", () => {
  const out = reflowed(
    measured(
      [["p", 0, 100, 0]],
      [
        ["m1", 0, 0],
        ["m2", 30, 1],
        ["m3", 62, 2],
      ],
      [
        ["m1", 60],
        ["m2", 10],
        ["m3", 10],
      ],
      { m1: "p", m3: "p" },
    ),
  );
  assertEquals(out.margins, new Map());
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 0],
      ["m3", 68],
    ]),
  );
});

test("stack -- notes go under the text of their block and push the blocks below", () => {
  const out = new SidenoteLayout(
    measured(
      [
        ["p1", 0, 40, 0],
        ["p2", 60, 20, 0],
      ],
      [
        ["m1", 0, 0],
        ["m2", 20, 1],
        ["m3", 60, 2],
      ],
      [
        ["m1", 30],
        ["m2", 20],
        ["m3", 10],
      ],
      { m1: "p1", m2: "p1", m3: "p2" },
    ),
    "stacked",
  );
  assertEquals(
    out.margins,
    new Map([
      ["p1", { before: 0, after: 66 }],
      ["p2", { before: 0, after: 18 }],
    ]),
  );
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 48],
      ["m2", 86],
      ["m3", 154],
    ]),
  );
});

test("stack -- reproduces its output from the settled state", () => {
  const out = new SidenoteLayout(
    measured(
      [
        ["p1", 0, 40, 0, 66],
        ["p2", 126, 20, 0, 18],
      ],
      [
        ["m1", 0, 0],
        ["m2", 20, 1],
        ["m3", 126, 2],
      ],
      [
        ["m1", 30],
        ["m2", 20],
        ["m3", 10],
      ],
      { m1: "p1", m2: "p1", m3: "p2" },
    ),
    "stacked",
  );
  assertEquals(
    out.margins,
    new Map([
      ["p1", { before: 0, after: 66 }],
      ["p2", { before: 0, after: 18 }],
    ]),
  );
  assertEquals(
    out.sidenoteTops,
    new Map([
      ["m1", 48],
      ["m2", 86],
      ["m3", 154],
    ]),
  );
});

test("stack -- a side layout spacer is removed and marks without notes leave no spacer", () => {
  const out = new SidenoteLayout(
    measured(
      [
        ["p1", 0, 30, 20, 10],
        ["p2", 100, 20, 0],
      ],
      [
        ["m1", 20, 0],
        ["m2", 100, 1],
      ],
      [["m1", 30]],
      { m1: "p1", m2: "p2" },
    ),
    "stacked",
  );
  assertEquals(out.margins, new Map([["p1", { before: 0, after: 38 }]]));
  assertEquals(out.sidenoteTops, new Map([["m1", 38]]));
});

test("pairMarks -- orders marks within their start blocks, dropping marks without a start", () => {
  const block = (key: string, top: number) => ({ key, top, height: 20, before: 0, after: 0 });
  const starts = new Map<string, SpanStart>([
    ["b", { top: 10, blockKey: "p1" }],
    ["a", { top: 10, blockKey: "p1" }],
    ["c", { top: 5, blockKey: "p1" }],
    ["d", { top: 40, blockKey: "p2" }],
  ]);
  const marks = [
    { id: "a", offset: 7 },
    { id: "b", offset: 3 },
    { id: "c", offset: 9 },
    { id: "d", offset: 0 },
    { id: "unmeasured", offset: 1 },
  ];
  assertEquals(pairMarks([block("p1", 0), block("p2", 30)], starts, marks).blocks, [
    {
      ...block("p1", 0),
      marks: [
        { id: "c", top: 5 },
        { id: "b", top: 10 },
        { id: "a", top: 10 },
      ],
    },
    { ...block("p2", 30), marks: [{ id: "d", top: 40 }] },
  ]);
});
