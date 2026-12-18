import { Option, Schema } from "effect";

import { lineToOffset } from "./lines.ts";
import { Span } from "./span.ts";
import type { TokenizedText } from "./tokenized.ts";

/** A span with its text and the words around it, for finding the span again in an edited text. */
export const Anchor = Schema.Struct({
  ...Span.fields,
  selectedText: Schema.String,
  beforeContext: Schema.String,
  afterContext: Schema.String,
});
export type Anchor = typeof Anchor.Type;

/** Characters of context captured on each side of an anchor, snapped to whole words. */
const CONTEXT_LENGTH = 60;

/**
 * Finds `selectedText` in `text`, the copy nearest the start of `line` when given, with the words
 * around it.
 */
export function anchorText(
  text: TokenizedText,
  { selectedText, line }: { readonly selectedText: string; readonly line?: number },
): Option.Option<Anchor> {
  const near = line === undefined ? 0 : lineToOffset(text.text, line);
  return Option.map(Option.fromNullishOr(text.findExactNear(selectedText, near)), (offset) => ({
    selectedText,
    offset,
    length: selectedText.length,
    beforeContext: text.captureBeforeContext(offset, CONTEXT_LENGTH),
    afterContext: text.captureAfterContext(offset + selectedText.length, CONTEXT_LENGTH),
  }));
}
