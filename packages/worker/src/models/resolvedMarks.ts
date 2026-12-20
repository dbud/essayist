import {
  type Anchor,
  anchorLines,
  IndexedText,
  type ResolvedSpan,
  resolveAnchors,
  splitLineMentions,
} from "@essayist/core";
import { computed, type ReadonlySignal } from "@preact/signals";

import type { FileContents } from "./fileContents.ts";
import type { FileReviewByKey } from "./fileReviewByKey.ts";
import type { MarkData } from "./marks.data.ts";
import { asyncComputed } from "./utils/asyncComputed.ts";
import { deepComputed } from "./utils/deepComputed.ts";

/** A mark of the review as the editor shows it: on its text, or stale when the text is gone. */
export type Mark = MarkData & ResolvedSpan;

/** The span id of `line` in the reviewed text, with lines counted from 1. */
export const lineSpanId = (line: number): string => `L${line}`;

export interface ResolvedMarks {
  /**
   * Spans of the review in the live editor text: its marks by id, and the line mentions in its
   * comments by `lineSpanId`.
   */
  spans: ReadonlySignal<ReadonlyMap<string, ResolvedSpan>>;
  /** The marks of the review, on their spans. */
  resolved: ReadonlySignal<readonly Mark[]>;
  /** True while an edit is pending a debounced resolution pass. */
  resolving: ReadonlySignal<boolean>;
}

function anchorsOf(marks: readonly MarkData[], text: IndexedText): Map<string, Anchor> {
  const anchors = new Map<string, Anchor>(marks.map((mark) => [mark.id, mark]));
  const lines = marks.flatMap(({ comment }) =>
    splitLineMentions(comment).flatMap((part) => (typeof part === "string" ? [] : [part.line])),
  );
  for (const [line, anchor] of anchorLines(text, lines)) anchors.set(lineSpanId(line), anchor);
  return anchors;
}

const unmoved = (anchors: ReadonlyMap<string, Anchor>): ReadonlyMap<string, ResolvedSpan> =>
  new Map(
    Array.from(anchors, ([id, { offset, length }]) => [id, { offset, length, status: "resolved" }]),
  );

export function createResolvedMarks(
  fileContents: FileContents,
  reviews: FileReviewByKey,
): ResolvedMarks {
  const review = computed(() => reviews.current.value?.latest.value ?? null);
  const marks = computed(() => review.value?.marks ?? []);
  const baseline = computed(() =>
    review.value === null ? null : new IndexedText(review.value.content),
  );
  const anchors = computed(() =>
    baseline.value === null ? new Map<string, Anchor>() : anchorsOf(marks.value, baseline.value),
  );

  const live = computed(() => {
    const file = fileContents.current.value;
    return file === null || file.version.value === null ? null : file.indexedMarkdown.value;
  });
  // The inputs of a resolution pass, while the live text differs from the reviewed text.
  const drift = computed(() =>
    baseline.value === null ||
    live.value === null ||
    live.value.text === baseline.value.text ||
    anchors.value.size === 0
      ? null
      : { anchors: anchors.value, baseline: baseline.value, live: live.value },
  );

  const { stale: reanchoring, value: reanchored } = asyncComputed(
    () => drift.value,
    async (input) =>
      input === null ? null : resolveAnchors(input.anchors, input.baseline, input.live),
    { initial: null, skip: import.meta.env.SSR },
  );

  // While the texts differ, the last resolution stays until the debounced pass replaces it;
  // otherwise the anchors keep their offsets.
  const spans = deepComputed((): ReadonlyMap<string, ResolvedSpan> => {
    if (drift.value !== null && reanchored.value !== null) return reanchored.value;
    return live.value === null ? new Map() : unmoved(anchors.value);
  });

  const resolved = deepComputed(() =>
    marks.value.flatMap((mark) => {
      const span = spans.value.get(mark.id);
      return span === undefined ? [] : [{ ...mark, ...span }];
    }),
  );

  const resolving = computed(() => drift.value !== null && reanchoring.value);

  return { spans, resolved, resolving };
}
