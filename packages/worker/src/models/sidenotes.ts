import { computed, createModel, signal } from "@preact/signals";
import type { NodeKey } from "lexical";

import { FALLBACK_COLOR } from "#/editor/markColors.ts";
import { type Extent, extentOf, splitByBounds } from "#/geometry/extent.ts";
import {
  SidenoteLayout,
  type SidenoteLayoutMode,
  type Measured,
  type MeasuredSidenotes,
  pairMarks,
  type Spacer,
} from "#/geometry/sidenoteLayout.ts";

import type { Layout } from "./layout.ts";
import type { Mark, Marks } from "./marks.ts";
import { deepComputed } from "./utils/deepComputed.ts";

// mark id -> rendered sidenote height (px).
export type SidenoteHeights = Map<string, number>;

export interface SidenoteEntry {
  mark: Mark;
  ordinal: number;
  markTop: number; // raw mark position, before stacking
  active: boolean;
  color: string; // category color or fallback (markColors.ts)
}

interface SidenoteViewBase {
  key: string;
  entry: SidenoteEntry;
}

// A sidenote with its extent in the column; `bottom` equals `top` until its height is measured.
interface PlacedSidenote extends SidenoteViewBase, Extent {}

export interface SidenoteView extends PlacedSidenote {
  // Unmeasured, or past a viewport edge in aside mode.
  hidden: boolean;
}

// An offscreen ghost pinned to a viewport edge by the CSS in GhostSidenote.
export interface GhostSidenoteView extends SidenoteViewBase {
  ghost: "top" | "bottom";
  trueTop: number; // scroll target on click
}

// Editor width in rem below which sidenotes are stacked.
const STACKED_BELOW = 48;

interface SidenotesDeps {
  marks: Marks;
  layout: Layout;
}

function sidenotes({ marks, layout }: SidenotesDeps) {
  const scrollTop = signal(0);
  const viewportHeight = signal(0);
  const viewportWidthRem = signal(0); // 0 until measured
  const layoutMode = computed((): SidenoteLayoutMode => {
    const width = viewportWidthRem.value;
    return width > 0 && width < STACKED_BELOW ? "stacked" : "aside";
  });
  const heights = signal<SidenoteHeights>(new Map());

  const measuredMarks = computed(() => pairMarks(layout.blocks.value, marks.readingOrder.value));

  // Unmeasured cards read 0, so a mark keeps its stacking slot until its height is measured.
  const measuredSidenotes = computed((): MeasuredSidenotes => ({
    sidenotes: marks.all.value.map(({ id }) => ({
      id,
      height: heights.value.get(id) ?? 0,
    })),
  }));

  const measured = deepComputed((): Measured => ({
    ...measuredMarks.value,
    ...measuredSidenotes.value,
  }));

  const sidenoteLayout = computed(
    (): SidenoteLayout => new SidenoteLayout(measured.value, layoutMode.value),
  );
  const sidenoteTops = deepComputed(
    (): ReadonlyMap<string, number> => sidenoteLayout.value.sidenoteTops,
  );
  const margins = deepComputed((): ReadonlyMap<NodeKey, Spacer> => sidenoteLayout.value.margins);

  const entries = deepComputed((): SidenoteEntry[] => {
    const byId = new Map(marks.all.value.map((mark) => [mark.id, mark]));
    return marks.readingOrder.value.flatMap(({ id, top }) => {
      const mark = byId.get(id);
      if (mark === undefined) return [];
      return [
        {
          mark,
          markTop: top,
          ordinal: marks.ordinals.value.get(id) ?? 0,
          active: marks.activeMarkIds.value.has(id),
          color: marks.colorById.value.get(id) ?? FALLBACK_COLOR,
        },
      ];
    });
  });

  const placed = deepComputed((): PlacedSidenote[] =>
    entries.value.flatMap((entry) => {
      const top = sidenoteTops.value.get(entry.mark.id);
      if (top === undefined) return [];
      const bottom = top + (heights.value.get(entry.mark.id) ?? 0);
      return [{ key: entry.mark.id, entry, top, bottom }];
    }),
  );

  // The visible part of the scroll container, in content coordinates; null until measured.
  const viewport = computed((): Extent | null =>
    viewportHeight.value > 0
      ? extentOf({ top: scrollTop.value, height: viewportHeight.value })
      : null,
  );

  // In aside mode, the measured sidenotes split by the viewport. A sidenote touching an edge is in
  // view and gets no ghost. Null in stacked mode, where sidenotes scroll with the text, and until
  // the viewport is measured.
  const split = computed(() => {
    if (layoutMode.value === "stacked" || viewport.value === null) return null;
    const withHeights = placed.value.filter(({ key }) => heights.value.has(key));
    return splitByBounds(withHeights, viewport.value);
  });

  const views = deepComputed((): SidenoteView[] => {
    const { before = [], after = [] } = split.value ?? {};
    const outside = new Set([...before, ...after].map(({ key }) => key));
    return placed.value.map((view) => ({
      ...view,
      hidden: !heights.value.has(view.key) || outside.has(view.key),
    }));
  });

  // The nearest sidenote past this viewport edge. Ghosts render beneath real sidenotes, which hide
  // them where they overlap.
  const edgeGhost = (direction: "top" | "bottom"): GhostSidenoteView | null => {
    const view = direction === "top" ? split.value?.before.at(-1) : split.value?.after.at(0);
    if (view === undefined) return null;
    return {
      key: `${view.key}:ghost-${direction}`,
      entry: view.entry,
      trueTop: view.top,
      ghost: direction,
    };
  };

  const topGhost = computed(() => edgeGhost("top"));
  const bottomGhost = computed(() => edgeGhost("bottom"));

  return {
    heights,
    entries,
    margins,
    views,
    topGhost,
    bottomGhost,
    scrollTop,
    viewportHeight,
    viewportWidthRem,
    layoutMode,
  };
}

/**
 * Sidenote presentation for the open editor. The Sidenotes column writes the heights, and the
 * scroll container writes the scroll position and the viewport size; everything else derives here,
 * from the marks and the layout. `entries` only includes measured marks.
 */
export const SidenotesModel = createModel(sidenotes);

export type Sidenotes = InstanceType<typeof SidenotesModel>;
