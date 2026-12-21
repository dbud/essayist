import { anchorLines, splitLineMentions } from "@essayist/core";
import { computed, createModel, type ReadonlySignal } from "@preact/signals";

import type { Reviewed } from "./reviewed.ts";
import type { SpanAnchors, Spans } from "./spans.ts";

/** The span id of `line` in the reviewed text, with lines counted from 1. */
export const lineSpanId = (line: number): string => `L${line}`;

function editorLines(reviewed: ReadonlySignal<Reviewed | null>, spans: Spans) {
  // Anchors of the mentioned lines, by `lineSpanId`.
  const anchors = computed((): SpanAnchors => {
    if (reviewed.value === null) return new Map();
    const { marks, text } = reviewed.value;
    const lines = marks.flatMap(({ comment }) =>
      splitLineMentions(comment).flatMap((part) => (typeof part === "string" ? [] : [part.line])),
    );
    return new Map(
      Array.from(anchorLines(text, lines), ([line, anchor]) => [lineSpanId(line), anchor]),
    );
  });

  return { spans: spans.track(anchors) };
}

/** The lines mentioned in the comments of the review, in the open editor. */
export const LinesModel = createModel(editorLines);

export type Lines = InstanceType<typeof LinesModel>;
