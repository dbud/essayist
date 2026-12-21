import { computed, createModel, type ReadonlySignal } from "@preact/signals";

import { colorForMark } from "#/editor/markColors.ts";

import type { Categories } from "./categories.ts";
import { getEditorSelection } from "./editorSelection.ts";
import type { FileSelection } from "./fileSelection.ts";
import type { Layout, MeasuredBlock, SpanStart } from "./layout.ts";
import type { Spans } from "./spans.ts";
import { deepComputed } from "./utils/deepComputed.ts";

// mark id -> 1-based ordinal in reading order.
export type MarkOrdinals = ReadonlyMap<string, number>;

export interface MarkStart extends SpanStart {
  readonly id: string;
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

function editorMarks(
  selected: ReadonlySignal<FileSelection | null>,
  spans: Spans,
  layout: Layout,
  categories: Categories,
) {
  const spanIds = computed((): readonly string[] => {
    const selection = selected.value;
    return selection === null || selection.fileId === null
      ? []
      : getEditorSelection(selection).spanIds.value;
  });
  const markIds = computed(() => new Set(spans.marks.value.map(({ id }) => id)));

  // The marks at the caret, and the innermost of them.
  const activeMarkIds = computed(
    (): ReadonlySet<string> => new Set(spanIds.value.filter((id) => markIds.value.has(id))),
  );
  const innerMarkId = computed(() => spanIds.value.find((id) => markIds.value.has(id)) ?? null);

  const readingOrder = deepComputed(() =>
    orderMarks(layout.blocks.value, layout.starts.value, spans.marks.value),
  );
  const ordinals = computed(
    (): MarkOrdinals => new Map(readingOrder.value.map(({ id }, i) => [id, i + 1])),
  );

  // mark id -> the category color of each mark, for its label and highlight bands.
  const colorById = computed(
    () => new Map(spans.marks.value.map((m) => [m.id, colorForMark(m, categories)])),
  );

  return { activeMarkIds, innerMarkId, readingOrder, ordinals, colorById };
}

/** The marks of the open editor, picked out of its spans and ordered by the layout. */
export const MarksModel = createModel(editorMarks);

export type Marks = InstanceType<typeof MarksModel>;
