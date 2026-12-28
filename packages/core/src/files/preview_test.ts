import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { previewOf } from "./preview.ts";

test("previewOf -- a heading on the first line is the title", () => {
  assertEquals(previewOf("# On Walking\n\nI walk every morning.\n\nIt clears my head."), {
    title: "On Walking",
    opening: "I walk every morning.\nIt clears my head.",
  });
});

test("previewOf -- a first line of text is part of the opening", () => {
  assertEquals(previewOf("I walk every morning.\n\n## Why\n\nIt clears my head."), {
    title: null,
    opening: "I walk every morning.\nWhy\nIt clears my head.",
  });
});

test("previewOf -- the lines of a block are joined", () => {
  assertEquals(
    previewOf("I walk\nevery morning.\n\nIt clears\nmy head.").opening,
    ["I walk every morning.", "It clears my head."].join("\n"),
  );
});

test("previewOf -- markers of blocks, links and emphasis are dropped", () => {
  const head = "> A **bold** [claim](https://example.com) and `code`.\n\n- first\n2. second";
  assertEquals(previewOf(head).opening, "A bold claim and code.\nfirst second");
});

test("previewOf -- an empty document has no title and an empty opening", () => {
  assertEquals(previewOf("  \n\n"), { title: null, opening: "" });
});

test("previewOf -- a long title and a long opening are cut", () => {
  const preview = previewOf(`# ${"t".repeat(400)}\n\n${"o".repeat(1000)}`);
  assertEquals([preview.title?.length, preview.opening.length], [150, 300]);
});
