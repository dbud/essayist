import { computed, createModel, signal } from "@preact/signals";
import type { NodeKey } from "lexical";

import { FALLBACK_COLOR } from "#/editor/markColors.ts";
import { asideView, type Edge } from "#/geometry/asideView.ts";
import { type Extent, extentOf, hull } from "#/geometry/extent.ts";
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
  edge: Edge;
  trueTop: number; // scroll target on click
  occlusion: number; // the fraction (0..1) of the ghost covered by the panel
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

  const bottom = computed(() => hull(placed.value)?.bottom ?? 0);

  // The visible part of the scroll container, in content coordinates; null until measured.
  const viewport = computed((): Extent | null =>
    viewportHeight.value > 0
      ? extentOf({ top: scrollTop.value, height: viewportHeight.value })
      : null,
  );

  // The aside view of the measured sidenotes; null in stacked mode, where sidenotes scroll with the
  // text, and until the viewport is measured.
  const aside = computed(() => {
    if (layoutMode.value === "stacked" || viewport.value === null) return null;
    const withHeights = placed.value.filter(({ key }) => heights.value.has(key));
    return asideView(withHeights, viewport.value);
  });

  const views = deepComputed((): SidenoteView[] => {
    const inside = aside.value && new Set(aside.value.inside.map(({ key }) => key));
    return placed.value.map((view) => ({
      ...view,
      hidden: !heights.value.has(view.key) || (inside !== null && !inside.has(view.key)),
    }));
  });

  const panel = computed(() => aside.value?.panel ?? null);

  // Ghosts render beneath real sidenotes and the panel, which hide them where they overlap.
  const ghost = (edge: Edge): GhostSidenoteView | null => {
    const pinned = aside.value?.pinned[edge] ?? null;
    if (pinned === null) return null;
    const { sidenote, occlusion } = pinned;
    return {
      key: `${sidenote.key}:ghost-${edge}`,
      entry: sidenote.entry,
      trueTop: sidenote.top,
      edge,
      occlusion,
    };
  };
  const topGhost = computed(() => ghost("top"));
  const bottomGhost = computed(() => ghost("bottom"));

  return {
    heights,
    entries,
    margins,
    views,
    topGhost,
    bottomGhost,
    panel,
    bottom,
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
