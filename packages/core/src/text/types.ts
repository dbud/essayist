import { Schema } from "effect";

/** A range of text. */
export const Span = Schema.Struct({ offset: Schema.Int, length: Schema.Int });
export type Span = typeof Span.Type;

/** A span with its text and the words around it, for finding the span again in an edited text. */
export const Anchor = Schema.Struct({
  ...Span.fields,
  selectedText: Schema.String,
  beforeContext: Schema.String,
  afterContext: Schema.String,
});
export type Anchor = typeof Anchor.Type;
