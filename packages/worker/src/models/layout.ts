import { createModel, signal } from "@preact/signals";
import type { NodeKey } from "lexical";

import { deepComputed } from "./utils/deepComputed.ts";

/** A rect relative to the editor column. */
export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A span fragment without its DOM element, in editor column coordinates. */
export interface MeasuredFragment {
  readonly ids: readonly string[];
  readonly key: NodeKey;
  readonly badgeBlockKey: NodeKey; // the visual container of the fragment, per $badgeBlockOf
  readonly lines: readonly Rect[]; // its line boxes, in order
  // Right edge and top of its last line, null when it has no laid-out text.
  readonly end: { readonly left: number; readonly top: number } | null;
}

// A highlight band for a single span id and line box. Overlapping ids each get their own band per
// line.
export interface SpanFragmentRect extends Rect {
  readonly id: string;
  readonly order: number; // band index within the line (0 = topmost span)
  readonly bandCount: number; // bands on this line
}

/** A block that spans touch, with its spacers. */
export interface MeasuredBlock {
  readonly key: NodeKey;
  readonly top: number;
  readonly height: number; // text height, excluding spacers
  readonly before: number; // spacer above the text
  readonly after: number; // spacer below the text
}

/** The top-most line of a span, and the block of that line. */
export interface SpanStart {
  readonly top: number;
  readonly blockKey: NodeKey;
}

/** A fragment end with the ids of the spans that end there. */
export interface SpanEnd {
  readonly key: NodeKey;
  readonly left: number;
  readonly top: number;
  readonly ids: readonly string[];
}

/**
 * Highlight rects for the spans of `ids`: every line box of a fragment gets a rect per id of `ids`
 * it carries, stacked by segment order, in column coordinates. Color resolution happens elsewhere,
 * by span id.
 */
export function computeSpanFragmentRects(
  fragments: ReadonlyArray<MeasuredFragment>,
  ids: ReadonlySet<string>,
): SpanFragmentRect[] {
  return fragments.flatMap((fragment) => {
    const picked = fragment.ids.filter((id) => ids.has(id));
    const bandCount = picked.length;
    return fragment.lines.flatMap(({ left, top, width, height }) =>
      picked.map((id, order) => ({ id, left, top, width, height, order, bandCount })),
    );
  });
}

/**
 * The fragment ends where spans end, by the rightmost-per-block rule: a span ends at its last
 * fragment in each badge block. `fragments` are in document order.
 */
export function spanEnds(fragments: ReadonlyArray<MeasuredFragment>): SpanEnd[] {
  const fragmentEndingIds = endingIds(fragments);
  return fragments.flatMap(({ key, end }, i) => {
    const ids = fragmentEndingIds[i];
    return end === null || ids.length === 0 ? [] : [{ key, ...end, ids }];
  });
}

/**
 * Per fragment, the ids that end there: a span ends on its last fragment in each badge block, so
 * an id survives only when the next fragment of the same badge block stops carrying it. `fragments`
 * must be in document order; fragments of the same span in a block are contiguous in that order, so
 * one neighbor step decides.
 */
export function endingIds(fragments: ReadonlyArray<MeasuredFragment>): string[][] {
  const result: string[][] = [];
  for (let i = 0; i < fragments.length; i++) {
    const { ids, badgeBlockKey } = fragments[i];
    const next = fragments[i + 1];
    const continues = next !== undefined && next.badgeBlockKey === badgeBlockKey ? next.ids : null;
    result.push(ids.filter((id) => !continues?.includes(id)));
  }
  return result;
}

/**
 * Layout of the spans in the open editor. The measure pass writes the fragments, blocks and starts,
 * and retracts them when it unmounts; everything else derives here.
 */
export const LayoutModel = createModel(() => {
  const fragments = signal<readonly MeasuredFragment[]>([]);
  // The blocks by ascending top.
  const blocks = signal<readonly MeasuredBlock[]>([]);
  const starts = signal<ReadonlyMap<string, SpanStart>>(new Map());
  const ends = deepComputed(() => spanEnds(fragments.value));
  return { fragments, blocks, starts, ends };
});

export type Layout = InstanceType<typeof LayoutModel>;
