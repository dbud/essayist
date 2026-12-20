import {
  type Anchor,
  anchorLines,
  IndexedText,
  resolveAnchors,
  type TrackedSpan,
  splitLineMentions,
} from "@essayist/core";
import { computed, createModel, type ReadonlySignal } from "@preact/signals";

import type { FileContents } from "./fileContents.ts";
import type { FileReviewByKey } from "./fileReviewByKey.ts";
import type { MarkData } from "./marks.data.ts";
import { asyncComputed } from "./utils/asyncComputed.ts";
import { deepComputed } from "./utils/deepComputed.ts";

/** A mark of the review as the editor shows it: on its text, or lost when the text is gone. */
export type Mark = MarkData & TrackedSpan;

/** The span id of `line` in the reviewed text, with lines counted from 1. */
export const lineSpanId = (line: number): string => `L${line}`;

export interface Spans {
  /**
   * Spans of the review in the live editor text: its marks by id, and the line mentions in its
   * comments by `lineSpanId`.
   */
  byId: ReadonlySignal<ReadonlyMap<string, TrackedSpan>>;
  /** The marks of the review, on their spans. */
  marks: ReadonlySignal<readonly Mark[]>;
}

function anchorsOf(marks: readonly MarkData[], text: IndexedText): Map<string, Anchor> {
  const anchors = new Map<string, Anchor>(marks.map((mark) => [mark.id, mark]));
  const lines = marks.flatMap(({ comment }) =>
    splitLineMentions(comment).flatMap((part) => (typeof part === "string" ? [] : [part.line])),
  );
  for (const [line, anchor] of anchorLines(text, lines)) anchors.set(lineSpanId(line), anchor);
  return anchors;
}

const unmoved = (anchors: ReadonlyMap<string, Anchor>): ReadonlyMap<string, TrackedSpan> =>
  new Map(
    Array.from(anchors, ([id, { offset, length }]) => [id, { offset, length, status: "found" }]),
  );

export const SpansModel = createModel(
  (fileContents: FileContents, reviews: FileReviewByKey): Spans => {
    const review = computed(() => reviews.current.value?.latest.value ?? null);
    const reviewMarks = computed(() => review.value?.marks ?? []);
    const baseline = computed(() =>
      review.value === null ? null : new IndexedText(review.value.content),
    );
    const anchors = computed(() =>
      baseline.value === null
        ? new Map<string, Anchor>()
        : anchorsOf(reviewMarks.value, baseline.value),
    );

    const live = computed(() => {
      const file = fileContents.current.value;
      return file === null || file.version.value === null ? null : file.markdown.value;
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

    const { value: reanchored } = asyncComputed(
      () => drift.value,
      async (input) =>
        input === null ? null : resolveAnchors(input.anchors, input.baseline, input.live),
      { initial: null, skip: import.meta.env.SSR },
    );

    // While the texts differ, the last resolution stays until the debounced pass replaces it;
    // otherwise the anchors keep their offsets.
    const byId = deepComputed((): ReadonlyMap<string, TrackedSpan> => {
      if (drift.value !== null && reanchored.value !== null) return reanchored.value;
      return live.value === null ? new Map() : unmoved(anchors.value);
    });

    const marks = deepComputed(() =>
      reviewMarks.value.flatMap((mark) => {
        const span = byId.value.get(mark.id);
        return span === undefined ? [] : [{ ...mark, ...span }];
      }),
    );

    return { byId, marks };
  },
);
