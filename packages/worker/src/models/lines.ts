import { anchorLines, splitLineMentions } from "@essayist/core";
import { computed, createModel, effect, type ReadonlySignal, signal } from "@preact/signals";

import { computeSpanFragmentRects, type Layout, type SpanFragmentRect } from "./layout.ts";
import type { Reviewed } from "./reviewed.ts";
import type { SpanAnchors, Spans } from "./spans.ts";
import { deepComputed } from "./utils/deepComputed.ts";

/** The span id of `line` in the reviewed text, with lines counted from 1. */
export const lineSpanId = (line: number): string => `L${line}`;

/** A `§N` label at the start of a mentioned line. */
export interface LineLabel {
  readonly id: string;
  readonly number: string;
  readonly left: number;
  readonly top: number;
}

/**
 * Labels with the display `numbers` at the start of the lines with rects. `rects` are in document
 * order.
 */
export function computeLineLabels(
  rects: readonly SpanFragmentRect[],
  numbers: ReadonlyMap<number, string>,
): LineLabel[] {
  const firstRects = new Map<string, SpanFragmentRect>();
  for (const rect of rects) if (!firstRects.has(rect.id)) firstRects.set(rect.id, rect);
  return Array.from(numbers).flatMap(([line, number]) => {
    const rect = firstRects.get(lineSpanId(line));
    return rect === undefined ? [] : [{ id: rect.id, number, left: rect.left, top: rect.top }];
  });
}

interface LinesDeps {
  reviewed: ReadonlySignal<Reviewed | null>;
  spans: Spans;
  caretSpanIds: ReadonlySignal<readonly string[]>;
  layout: Layout;
}

function editorLines({ reviewed, spans, caretSpanIds, layout }: LinesDeps) {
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
  const numbers = computed(
    (): ReadonlyMap<number, string> => reviewed.value?.text.lines.displayNumbers() ?? new Map(),
  );

  const rects = deepComputed(() =>
    computeSpanFragmentRects(layout.fragments.value, new Set(lineSpans.value.keys())),
  );
  const labels = deepComputed(() => computeLineLabels(rects.value, numbers.value));

  // Span ids of the line whose mention is hovered or focused, and of the line last jumped to.
  const hoveredId = signal<string | null>(null);
  const clickedId = signal<string | null>(null);
  const activeIds = computed(
    (): ReadonlySet<string> =>
      new Set([hoveredId.value, clickedId.value].filter((id) => id !== null)),
  );

  if (!import.meta.env.SSR) {
    // A clicked line stays active until the caret leaves it.
    effect(() => {
      const caretIds = caretSpanIds.value;
      const id = clickedId.peek();
      if (id !== null && !caretIds.includes(id)) clickedId.value = null;
    });
  }

  return { spans: lineSpans, numbers, rects, labels, activeIds, hoveredId, clickedId };
}

/**
 * The lines mentioned in the comments of the review, in the open editor. The mentions in the
 * sidenotes write `hoveredId` and `clickedId`.
 */
export const LinesModel = createModel(editorLines);

export type Lines = InstanceType<typeof LinesModel>;
