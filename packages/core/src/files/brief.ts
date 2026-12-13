import { Schema } from "effect";

/** A field with suggested values that also takes any other text. */
const suggested = <const L extends ReadonlyArray<string>>(values: L) =>
  Schema.Union([Schema.Literals(values), Schema.String]);

/** What the writer says about a piece. Each version holds its own. */
export const Brief = Schema.Struct({
  genre: Schema.optionalKey(
    suggested([
      "personal essay",
      "argumentative essay",
      "op-ed",
      "explainer",
      "literary analysis",
      "newsletter",
      "statement of purpose",
      "academic paper",
    ]).annotate({
      description: "The kind of piece, which decides the standards a review applies.",
    }),
  ),
  stage: Schema.optionalKey(
    suggested(["notes", "rough draft", "working draft", "near final", "finished"]).annotate({
      description: "How far along the piece is, which decides how deep a review goes.",
    }),
  ),
  purpose: Schema.optionalKey(
    Schema.String.annotate({ description: "What the piece should do to its reader." }),
  ),
  audience: Schema.optionalKey(
    Schema.String.annotate({ description: "Who reads the piece, and what they already know." }),
  ),
  wants: Schema.optionalKey(
    Schema.String.annotate({ description: "What the writer wants a review to look at." }),
  ),
  notes: Schema.optionalKey(
    Schema.String.annotate({
      description:
        "Anything else a reviewer should know, such as a word limit or a deliberate style.",
    }),
  ),
});
export type Brief = typeof Brief.Type;
