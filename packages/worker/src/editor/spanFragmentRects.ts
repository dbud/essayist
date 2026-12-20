import type { MeasuredFragment, SpanFragmentRect } from "#/models/layout.ts";

/**
 * Highlight rects for span fragments: every line box of a fragment gets a rect per id it carries,
 * stacked by segment order, in column coordinates. Color resolution happens elsewhere, by span id.
 */
export function computeSpanFragmentRects(
  fragments: ReadonlyArray<MeasuredFragment>,
): SpanFragmentRect[] {
  return fragments.flatMap(({ ids, lines }) =>
    lines.flatMap(({ left, top, width, height }) =>
      ids.map((id, order) => ({ id, left, top, width, height, order, bandCount: ids.length })),
    ),
  );
}
