import { Option } from "effect";

import { lineToOffset } from "#/text/lines.ts";
import type { TokenizedText } from "#/text/tokenized.ts";

import type { MarkAnchor } from "./types.ts";

/** Characters of context captured on each side of a mark, snapped to whole words. */
const CONTEXT_SPAN = 60;

/** Finds `selectedText` in `text`, the copy nearest the start of `lineHint` when given, with the
 * words around it. */
export function anchorText(
  text: TokenizedText,
  { selectedText, lineHint }: { readonly selectedText: string; readonly lineHint?: number },
): Option.Option<MarkAnchor> {
  const near = lineHint === undefined ? 0 : lineToOffset(text.text, lineHint);
  return Option.map(Option.fromNullishOr(text.findExactNear(selectedText, near)), (offset) => ({
    selectedText,
    offset,
    length: selectedText.length,
    beforeContext: text.captureBeforeContext(offset, CONTEXT_SPAN),
    afterContext: text.captureAfterContext(offset + selectedText.length, CONTEXT_SPAN),
  }));
}
