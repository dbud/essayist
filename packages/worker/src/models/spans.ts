import {
  type Anchor,
  anchorLines,
  type IndexedText,
  resolveAnchors,
  type TrackedSpan,
  splitLineMentions,
} from "@essayist/core";
import { computed, createModel, type ReadonlySignal } from "@preact/signals";

import type { FileContents } from "./fileContents.ts";
import type { MarkData } from "./marks.data.ts";
import type { Reviewed } from "./reviewed.ts";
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

function spans(fileContents: FileContents, reviewed: ReadonlySignal<Reviewed | null>): Spans {
  const anchors = computed(() =>
    reviewed.value === null
      ? new Map<string, Anchor>()
      : anchorsOf(reviewed.value.marks, reviewed.value.text),
  );

  const live = computed(() => {
    const file = fileContents.current.value;
    return file === null || file.version.value === null ? null : file.markdown.value;
  });
  // The inputs of a resolution pass, while the live text differs from the reviewed text.
  const drift = computed(() => {
    const baseline = reviewed.value?.text ?? null;
    return baseline === null ||
      live.value === null ||
      live.value.text === baseline.text ||
      anchors.value.size === 0
      ? null
      : { anchors: anchors.value, baseline, live: live.value };
  });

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
    (reviewed.value?.marks ?? []).flatMap((mark) => {
      const span = byId.value.get(mark.id);
      return span === undefined ? [] : [{ ...mark, ...span }];
    }),
  );

  return { byId, marks };
}

export const SpansModel = createModel(spans);
