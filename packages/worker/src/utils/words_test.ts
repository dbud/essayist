import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { glueWords } from "./words.ts";

const seven = { line: 7 };
const nine = { line: 9 };

test("glueWords -- glues an item to the text touching it", () => {
  assertEquals(glueWords(["Does ", seven, "’s ‘paying for it’"]), [
    "Does ",
    [seven, "’s"],
    " ‘paying for it’",
  ]);
  assertEquals(glueWords(["(see ", seven, ")."]), ["(see ", [seven, ")."]]);
  assertEquals(glueWords(["x(", seven, ")y z"]), [["x(", seven, ")y"], " z"]);
});

test("glueWords -- puts items with no breakable space between them in a single word", () => {
  assertEquals(glueWords([seven, "–", nine]), [[seven, "–", nine]]);
  assertEquals(glueWords([seven, nine]), [[seven, nine]]);
});

test("glueWords -- breaks words at spaces, tabs and line breaks", () => {
  assertEquals(glueWords(["through ", seven, ", ", nine, " and"]), [
    "through ",
    [seven, ","],
    " ",
    [nine],
    " and",
  ]);
  assertEquals(glueWords(["a\t", seven, "\nb"]), ["a\t", [seven], "\nb"]);
});

test("glueWords -- keeps a no-break space inside the word", () => {
  assertEquals(glueWords(["see page\u00A0", seven]), ["see ", ["page\u00A0", seven]]);
});

test("glueWords -- drops empty strings and joins strings in a row", () => {
  assertEquals(glueWords([seven, "", " x"]), [[seven], " x"]);
  assertEquals(glueWords(["see pa", "ge", seven]), ["see ", ["page", seven]]);
  assertEquals(glueWords([seven, "’", "s two"]), [[seven, "’s"], " two"]);
  assertEquals(glueWords(["a", "", "b"]), ["ab"]);
});

test("glueWords -- leaves text without items as it is", () => {
  assertEquals(glueWords(["plain text"]), ["plain text"]);
  assertEquals(glueWords([]), []);
  assertEquals(glueWords([seven]), [[seven]]);
});
