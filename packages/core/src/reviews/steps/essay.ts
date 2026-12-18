import { Schema } from "effect";

import { IndexedText } from "#/text/indexed.ts";

import { subjectInput } from "./input.ts";

/** The text of the version under review, with numbered lines. */
export const essayInput = subjectInput({
  kind: "essay",
  schema: Schema.String,
  read: ({ content }) => new IndexedText(content).lines.numbered(),
});
