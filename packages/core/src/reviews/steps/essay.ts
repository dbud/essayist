import { Schema } from "effect";

import { numberLines } from "#/text/lines.ts";

import { subjectInput } from "./input.ts";

/** The text of the version under review, with numbered lines. */
export const essayInput = subjectInput({
  kind: "essay",
  schema: Schema.String,
  read: ({ content }) => numberLines(content),
});
