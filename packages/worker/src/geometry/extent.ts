export interface Box {
  readonly top: number;
  readonly height: number;
}

export interface Extent {
  readonly top: number;
  readonly bottom: number;
}

export const extentOf = (box: Box): Extent => ({ top: box.top, bottom: box.top + box.height });

// The smallest extent containing all the given extents; undefined only for an empty list.
export function hull(extents: readonly Extent[]): Extent | undefined {
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const extent of extents) {
    top = Math.min(top, extent.top);
    bottom = Math.max(bottom, extent.bottom);
  }
  return top <= bottom ? { top, bottom } : undefined;
}

// Splits `items` by `bounds` into `before` (starting above it), `after` (ending below it) and
// `inside`, each in the order of `items`. Touching an edge counts as inside, and an item past both
// edges goes in `before`.
export function splitByBounds<T extends Extent>(
  items: readonly T[],
  bounds: Extent,
): { before: T[]; inside: T[]; after: T[] } {
  const before: T[] = [];
  const inside: T[] = [];
  const after: T[] = [];
  for (const item of items) {
    if (item.top < bounds.top) before.push(item);
    else if (item.bottom > bounds.bottom) after.push(item);
    else inside.push(item);
  }
  return { before, inside, after };
}

// The fraction (0..1) of `extent` that `cover` covers.
export function coveredFraction(extent: Extent, cover: Extent): number {
  const overlap = Math.min(extent.bottom, cover.bottom) - Math.max(extent.top, cover.top);
  const length = extent.bottom - extent.top;
  return overlap <= 0 || length <= 0 ? 0 : Math.min(1, overlap / length);
}
