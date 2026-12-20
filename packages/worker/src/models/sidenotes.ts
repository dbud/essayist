import { type ReadonlySignal, computed, createModel, signal } from "@preact/signals";
import type { NodeKey } from "lexical";

import { FALLBACK_COLOR, colorForMark } from "#/editor/markColors.ts";
import {
  Layout,
  type LayoutMode,
  type Measured,
  type MeasuredMarks,
  type MeasuredSidenotes,
  type Spacer,
} from "#/geometry/layout.ts";

import type { Categories } from "./categories.ts";
import { getEditorSelection } from "./editorSelection.ts";
import type { FileSelection } from "./fileSelection.ts";
import type { Mark, Spans } from "./spans.ts";
import { deepComputed } from "./utils/deepComputed.ts";

// mark id -> rendered sidenote height (px).
export type SidenoteHeights = Map<string, number>;
// mark id -> 1-based ordinal in the measured order.
export type MarkOrdinals = Map<string, number>;

export interface SpanFragmentBadge {
  key: NodeKey;
  left: number; // end-x of the fragment text, relative to the editor column
  top: number; // line top at that end, relative to the editor column
  ordinals: number[]; // ordinals of the spans ending in this fragment, ascending
}

// A highlight band for a single span id and line box. Overlapping ids each get their own band per
// line.
export interface SpanFragmentRect {
  id: string; // span id this band belongs to
  left: number; // relative to the editor column
  top: number; // relative to the editor column
  width: number;
  height: number; // visual line box height
  order: number; // band index within the line (0 = topmost span)
  bandCount: number; // bands on this line
}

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

export interface SidenoteView extends SidenoteViewBase {
  top: number;
  height: number; // measured height, 0 while unmeasured
}

// An offscreen ghost pinned to a viewport edge by the CSS in GhostSidenote.
export interface GhostSidenoteView extends SidenoteViewBase {
  ghost: "top" | "bottom";
  trueTop: number; // scroll target on click
}

// Editor width in rem below which sidenotes are stacked.
const STACKED_BELOW = 48;

/**
 * Sidenote presentation for the open editor. The editor extension writes the measured mark data,
 * the badges, and the rects; the Sidenotes column writes the heights. The editor extension retracts
 * its data when it unmounts. Everything else derives here. `entries` only includes measured marks.
 */
export const SidenotesModel = createModel(
  (selected: ReadonlySignal<FileSelection | null>, spans: Spans, categories: Categories) => {
    const scrollTop = signal(0);
    const viewportHeight = signal(0);
    const viewportWidthRem = signal(0); // 0 until measured
    const layoutMode = computed((): LayoutMode => {
      const width = viewportWidthRem.value;
      return width > 0 && width < STACKED_BELOW ? "stacked" : "aside";
    });
    const measuredMarks = signal<MeasuredMarks>({ blocks: [] });
    const heights = signal<SidenoteHeights>(new Map());
    const spanFragmentBadges = signal<SpanFragmentBadge[]>([]);
    const spanFragmentRects = signal<SpanFragmentRect[]>([]);

    const activeMarkIds = computed((): ReadonlySet<string> => {
      const selection = selected.value;
      return selection === null || selection.fileId === null
        ? new Set()
        : getEditorSelection(selection).spanIds.value;
    });

    const marks = computed(() => measuredMarks.value.blocks.flatMap((block) => block.marks));

    const markOrdinals = computed((): MarkOrdinals => {
      const ordinals = new Map<string, number>();
      let next = 1;
      for (const { id } of marks.value) {
        if (!ordinals.has(id)) ordinals.set(id, next++);
      }
      return ordinals;
    });

    // mark id -> the category color of each mark, for its label and highlight bands.
    const colorById = computed(
      () => new Map(spans.marks.value.map((m) => [m.id, colorForMark(m, categories)])),
    );

    // Unmeasured cards read 0, so a mark keeps its stacking slot until its height is measured.
    const measuredSidenotes = computed((): MeasuredSidenotes => ({
      sidenotes: spans.marks.value.map(({ id }) => ({
        id,
        height: heights.value.get(id) ?? 0,
      })),
    }));

    const measured = deepComputed((): Measured => ({
      ...measuredMarks.value,
      ...measuredSidenotes.value,
    }));

    const layout = computed((): Layout => new Layout(measured.value, layoutMode.value));
    const sidenoteTops = deepComputed((): ReadonlyMap<string, number> => layout.value.sidenoteTops);
    const margins = deepComputed((): ReadonlyMap<NodeKey, Spacer> => layout.value.margins);

    const entries = deepComputed((): SidenoteEntry[] => {
      const byId = new Map(spans.marks.value.map((mark) => [mark.id, mark]));
      return marks.value.flatMap(({ id, top }) => {
        const mark = byId.get(id);
        if (mark === undefined) return [];
        return [
          {
            mark,
            markTop: top,
            ordinal: markOrdinals.value.get(id) ?? 0,
            active: activeMarkIds.value.has(id),
            color: colorById.value.get(id) ?? FALLBACK_COLOR,
          },
        ];
      });
    });

    const views = deepComputed((): SidenoteView[] =>
      entries.value.flatMap((entry) => {
        const top = sidenoteTops.value.get(entry.mark.id);
        if (top === undefined) return [];
        return [{ key: entry.mark.id, entry, top, height: heights.value.get(entry.mark.id) ?? 0 }];
      }),
    );

    // The nearest sidenote extending past this viewport edge, with a measured height. Strict:
    // at exact alignment the real sidenote wins and no ghost mounts. Ghosts render beneath real
    // sidenotes, which hide them where they overlap. In stacked mode, sidenotes scroll with the
    // text, so there are no ghosts.
    const edgeGhost = (direction: "top" | "bottom"): GhostSidenoteView | undefined => {
      if (layoutMode.value === "stacked") return undefined;
      const vh = viewportHeight.value;
      if (vh <= 0) return undefined;
      const vTop = scrollTop.value;
      const vBottom = vTop + vh;
      const candidate =
        direction === "bottom"
          ? views.value.find((v) => v.top + v.height > vBottom)
          : views.value.findLast((v) => v.top < vTop);
      if (!candidate || candidate.height <= 0) return undefined;
      const { entry, top } = candidate;
      return {
        key: `${entry.mark.id}:ghost-${direction}`,
        entry,
        trueTop: top,
        ghost: direction,
      };
    };

    const topGhost = computed(() => edgeGhost("top"));
    const bottomGhost = computed(() => edgeGhost("bottom"));

    return {
      measuredMarks,
      heights,
      markOrdinals,
      colorById,
      entries,
      margins,
      views,
      topGhost,
      bottomGhost,
      spanFragmentBadges,
      spanFragmentRects,
      scrollTop,
      viewportHeight,
      viewportWidthRem,
      layoutMode,
    };
  },
);

export type Sidenotes = InstanceType<typeof SidenotesModel>;
