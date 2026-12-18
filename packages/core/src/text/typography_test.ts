import { assertEquals } from "@std/assert";
import { test } from "vitest";

import { typeset } from "./typography.ts";

test("typeset -- curls quotations and apostrophes", () => {
  assertEquals(
    typeset("Does line 7's 'paying for it' already answer it?"),
    "Does line 7’s ‘paying for it’ already answer it?",
  );
  assertEquals(
    typeset("'without the charity extended to yesterday's intentions'."),
    "‘without the charity extended to yesterday’s intentions’.",
  );
  assertEquals(
    typeset('Calling privacy a "fiction" made me ask'),
    "Calling privacy a “fiction” made me ask",
  );
});

test("typeset -- opens a quotation after a bracket or a dash", () => {
  assertEquals(typeset("('an aside')"), "(‘an aside’)");
  assertEquals(typeset('["a note"]'), "[“a note”]");
  assertEquals(typeset("the draft–'ugly' on purpose"), "the draft–‘ugly’ on purpose");
  assertEquals(typeset("so-'called'"), "so-‘called’");
});

test("typeset -- curls nested quotations by the quote before them", () => {
  assertEquals(typeset(`"'a' b"`), "“‘a’ b”");
  assertEquals(typeset(`'she said "no"'`), "‘she said “no”’");
});

test("typeset -- keeps curly quotes and other text as they are", () => {
  assertEquals(typeset("‘already’ “curly”, don’t"), "‘already’ “curly”, don’t");
  assertEquals(typeset(""), "");
});
