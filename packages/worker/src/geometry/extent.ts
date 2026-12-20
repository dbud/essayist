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

// First item whose extent reaches past an edge. Strict: an extent ending exactly at the edge does
// not cross it.
export const firstAfterEdge = <T>(
  items: readonly T[],
  extent: (item: T) => Extent,
  edge: number,
): T | undefined => items.find((item) => extent(item).bottom > edge);

// Last item whose extent starts before an edge. Strict: an extent starting exactly at the edge is
// not before it.
export const lastBeforeEdge = <T>(
  items: readonly T[],
  extent: (item: T) => Extent,
  edge: number,
): T | undefined => items.findLast((item) => extent(item).top < edge);

export const outsideOf = (extent: Extent, bounds: Extent): boolean =>
  extent.top < bounds.top || extent.bottom > bounds.bottom;

// The fraction (0..1) of `extent` that `cover` covers.
export function coveredFraction(extent: Extent, cover: Extent): number {
  const overlap = Math.min(extent.bottom, cover.bottom) - Math.max(extent.top, cover.top);
  const length = extent.bottom - extent.top;
  return overlap <= 0 || length <= 0 ? 0 : Math.min(1, overlap / length);
}
