import { Schema } from "effect";

/** A range of text. */
export const Span = Schema.Struct({ offset: Schema.Int, length: Schema.Int });
export type Span = typeof Span.Type;
