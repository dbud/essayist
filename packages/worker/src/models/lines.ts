import { anchorLines, splitLineMentions } from "@essayist/core";
import { computed, createModel, type ReadonlySignal } from "@preact/signals";

import { computeSpanFragmentRects, type Layout } from "./layout.ts";
import type { Reviewed } from "./reviewed.ts";
import type { SpanAnchors, Spans } from "./spans.ts";
import { deepComputed } from "./utils/deepComputed.ts";

/** The span id of `line` in the reviewed text, with lines counted from 1. */
export const lineSpanId = (line: number): string => `L${line}`;

function editorLines(reviewed: ReadonlySignal<Reviewed | null>, spans: Spans, layout: Layout) {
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
  const lineSpans = spans.track(anchors);

  const rects = deepComputed(() =>
    computeSpanFragmentRects(layout.fragments.value, new Set(lineSpans.value.keys())),
  );

  return { spans: lineSpans, rects };
}

/** The lines mentioned in the comments of the review, in the open editor. */
export const LinesModel = createModel(editorLines);

export type Lines = InstanceType<typeof LinesModel>;
