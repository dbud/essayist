import { coveredFraction, type Extent, hull, splitByBounds } from "./extent.ts";

export type Edge = "top" | "bottom";

// The nearest sidenote past a viewport edge, with its extent pinned to that edge.
export interface PinnedSidenote<T> {
  readonly sidenote: T;
  readonly extent: Extent;
  readonly occlusion: number; // the fraction (0..1) of `extent` covered by the panel
}

export interface AsideView<T> {
  readonly inside: readonly T[];
  readonly pinned: Readonly<Record<Edge, PinnedSidenote<T> | null>>;
  readonly panel: Extent | null;
}

// Finds the sidenotes inside the viewport, pins the nearest past each edge to that edge, and places
// the background panel behind those inside. `sidenotes` are sorted by top, and a sidenote touching
// an edge is inside. The panel runs from the first sidenote inside, or the top of the bottom pinned
// one if higher, to the last sidenote inside, or the bottom of the top pinned one if lower.
export function asideView<T extends Extent>(
  sidenotes: readonly T[],
  viewport: Extent,
): AsideView<T> {
  const { before, inside, after } = splitByBounds(sidenotes, viewport);
  const top = pin(before.at(-1), "top", viewport);
  const bottom = pin(after.at(0), "bottom", viewport);

  const inView = hull(inside);
  const panelTop = Math.min(
    inView?.top ?? Number.POSITIVE_INFINITY,
    bottom?.extent.top ?? Number.POSITIVE_INFINITY,
  );
  const panelBottom = Math.max(
    inView?.bottom ?? Number.NEGATIVE_INFINITY,
    top?.extent.bottom ?? Number.NEGATIVE_INFINITY,
  );
  const panel = panelTop < panelBottom ? { top: panelTop, bottom: panelBottom } : null;

  const occluded = (at: Omit<PinnedSidenote<T>, "occlusion"> | null) =>
    at && { ...at, occlusion: panel === null ? 0 : coveredFraction(at.extent, panel) };
  return { inside, pinned: { top: occluded(top), bottom: occluded(bottom) }, panel };
}

// Pins `sidenote` to the `edge` of `viewport`, keeping its height.
function pin<T extends Extent>(sidenote: T | undefined, edge: Edge, viewport: Extent) {
  if (sidenote === undefined) return null;
  const height = sidenote.bottom - sidenote.top;
  const extent: Extent =
    edge === "top"
      ? { top: viewport.top, bottom: viewport.top + height }
      : { top: viewport.bottom - height, bottom: viewport.bottom };
  return { sidenote, extent };
}
