import { anchorLines, splitLineMentions } from "@essayist/core";
import { computed, type ReadonlySignal } from "@preact/signals";

import type { Reviewed } from "./reviewed.ts";
import type { SpanAnchors } from "./spans.ts";

/** The span id of `line` in the reviewed text, with lines counted from 1. */
export const lineSpanId = (line: number): string => `L${line}`;

/** The lines mentioned in the comments of the review, by `lineSpanId`. */
export function createLineAnchors(
  reviewed: ReadonlySignal<Reviewed | null>,
): ReadonlySignal<SpanAnchors> {
  return computed(() => {
    if (reviewed.value === null) return new Map();
    const { marks, text } = reviewed.value;
    const lines = marks.flatMap(({ comment }) =>
      splitLineMentions(comment).flatMap((part) => (typeof part === "string" ? [] : [part.line])),
    );
    return new Map(
      Array.from(anchorLines(text, lines), ([line, anchor]) => [lineSpanId(line), anchor]),
    );
  });
}
