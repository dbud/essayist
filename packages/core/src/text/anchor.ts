import { Option, Schema } from "effect";

import type { IndexedText } from "./indexed.ts";
import { Span } from "./span.ts";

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
  text: IndexedText,
  { selectedText, line }: { readonly selectedText: string; readonly line?: number },
): Option.Option<Anchor> {
  const near = line === undefined ? 0 : text.lines.start(line);
  return Option.map(Option.fromNullishOr(text.words.findExactNear(selectedText, near)), (offset) =>
    anchorAt(text, offset, selectedText),
  );
}

/**
 * Anchors each of `lines`, counted from 1, on the whole line. Blank lines and lines past the end
 * get no anchor.
 */
export function anchorLines(text: IndexedText, lines: Iterable<number>): Map<number, Anchor> {
  const anchors = new Map<number, Anchor>();
  for (const line of lines) {
    const selectedText = text.lines.text(line);
    if (selectedText.trim() === "") continue;
    anchors.set(line, anchorAt(text, text.lines.start(line), selectedText));
  }
  return anchors;
}

function anchorAt(text: IndexedText, offset: number, selectedText: string): Anchor {
  return {
    selectedText,
    offset,
    length: selectedText.length,
    beforeContext: text.words.captureBeforeContext(offset, CONTEXT_LENGTH),
    afterContext: text.words.captureAfterContext(offset + selectedText.length, CONTEXT_LENGTH),
  };
}
