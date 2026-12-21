import type { TrackedSpan } from "@essayist/core";
import { computed, createModel, type ReadonlySignal } from "@preact/signals";
import type { NodeKey } from "lexical";

import { colorForMark } from "#/editor/markColors.ts";

import type { Categories } from "./categories.ts";
import { getEditorSelection } from "./editorSelection.ts";
import type { FileSelection } from "./fileSelection.ts";
import {
  computeSpanFragmentRects,
  type Layout,
  type MeasuredBlock,
  type SpanEnd,
  type SpanStart,
} from "./layout.ts";
import type { MarkData } from "./marks.data.ts";
import type { Reviewed } from "./reviewed.ts";
import type { SpanAnchors, Spans } from "./spans.ts";
import { deepComputed } from "./utils/deepComputed.ts";

/** A mark of the review as the editor shows it: on its text, or lost when the text is gone. */
export type Mark = MarkData & TrackedSpan;

// mark id -> 1-based ordinal in reading order.
export type MarkOrdinals = ReadonlyMap<string, number>;

export interface MarkStart extends SpanStart {
  readonly id: string;
}

export interface MarkBadge {
  readonly key: NodeKey;
  readonly left: number; // end-x of the fragment text, relative to the editor column
  readonly top: number; // line top at that end, relative to the editor column
  readonly ordinals: readonly number[]; // ordinals of the marks ending in this fragment, ascending
}

/**
 * The marks with a start, in reading order: by the order of their start blocks, then top, then
 * offset, then id.
 */
export function orderMarks(
  blocks: readonly MeasuredBlock[],
  starts: ReadonlyMap<string, SpanStart>,
  marks: ReadonlyArray<{ readonly id: string; readonly offset: number }>,
): MarkStart[] {
  const blockOrder = new Map(blocks.map(({ key }, i) => [key, i]));
  return marks
    .flatMap(({ id, offset }) => {
      const start = starts.get(id);
      if (start === undefined) return [];
      const block = blockOrder.get(start.blockKey);
      return block === undefined ? [] : [{ ...start, id, offset, block }];
    })
    .toSorted(
      (a, b) => a.block - b.block || a.top - b.top || a.offset - b.offset || (a.id < b.id ? -1 : 1),
    )
    .map(({ id, top, blockKey }) => ({ id, top, blockKey }));
}

/** Ordinal badges at the span ends: the ordinals of the marks that end there, ascending. */
export function computeMarkBadges(
  ends: ReadonlyArray<SpanEnd>,
  ordinals: MarkOrdinals,
): MarkBadge[] {
  return ends.flatMap(({ key, left, top, ids }) => {
    const badgeOrdinals = ordinalsFor(ids, ordinals);
    return badgeOrdinals.length === 0 ? [] : [{ key, left, top, ordinals: badgeOrdinals }];
  });
}

// Ordinals for the ids of a fragment, ascending, dropping ids without an ordinal.
export function ordinalsFor(ids: readonly string[], ordinals: MarkOrdinals): number[] {
  return ids
    .map((id) => ordinals.get(id))
    .filter((n): n is number => n !== undefined)
    .toSorted((a, b) => a - b);
}

export function createMarkAnchors(
  reviewed: ReadonlySignal<Reviewed | null>,
): ReadonlySignal<SpanAnchors> {
  return computed(() => new Map((reviewed.value?.marks ?? []).map((mark) => [mark.id, mark])));
}

function editorMarks(
  selected: ReadonlySignal<FileSelection | null>,
  reviewed: ReadonlySignal<Reviewed | null>,
  spans: Spans,
  layout: Layout,
  categories: Categories,
) {
  const all = deepComputed((): readonly Mark[] =>
    (reviewed.value?.marks ?? []).flatMap((mark) => {
      const span = spans.byId.value.get(mark.id);
      return span === undefined ? [] : [{ ...mark, ...span }];
    }),
  );

  const spanIds = computed((): readonly string[] => {
    const selection = selected.value;
    return selection === null || selection.fileId === null
      ? []
      : getEditorSelection(selection).spanIds.value;
  });
  const markIds = computed(() => new Set(all.value.map(({ id }) => id)));

  // The marks at the caret, and the innermost of them.
  const activeMarkIds = computed(
    (): ReadonlySet<string> => new Set(spanIds.value.filter((id) => markIds.value.has(id))),
  );
  const innerMarkId = computed(() => spanIds.value.find((id) => markIds.value.has(id)) ?? null);

  const readingOrder = deepComputed(() =>
    orderMarks(layout.blocks.value, layout.starts.value, all.value),
  );
  const ordinals = computed(
    (): MarkOrdinals => new Map(readingOrder.value.map(({ id }, i) => [id, i + 1])),
  );

  // mark id -> the category color of each mark, for its label and highlight bands.
  const colorById = computed(
    () => new Map(all.value.map((m) => [m.id, colorForMark(m, categories)])),
  );

  const rects = deepComputed(() => computeSpanFragmentRects(layout.fragments.value, markIds.value));
  const badges = deepComputed(() => computeMarkBadges(layout.ends.value, ordinals.value));

  return { all, activeMarkIds, innerMarkId, readingOrder, ordinals, colorById, rects, badges };
}

/** The marks of the review in the open editor, on their spans and ordered by the layout. */
export const MarksModel = createModel(editorMarks);

export type Marks = InstanceType<typeof MarksModel>;
