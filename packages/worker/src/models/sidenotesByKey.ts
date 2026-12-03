import { computed, createModel, type ReadonlySignal, signal } from "@preact/signals";

import type { LayoutMode } from "#/geometry/layout.ts";

import type { Categories } from "./categories.ts";
import { type FileSelection, VersionKey } from "./fileSelection.ts";
import type { ResolvedMarks } from "./resolvedMarks.ts";
import { type Sidenotes, SidenotesModel } from "./sidenotes.ts";

// Editor width in rem below which sidenotes are stacked.
const STACKED_BELOW = 48;

export const SidenotesByKeyModel = createModel(
  (
    selected: ReadonlySignal<FileSelection | null>,
    resolvedMarks: ResolvedMarks,
    categories: Categories,
  ) => {
    const scrollTop = signal(0);
    const viewportHeight = signal(0);
    const viewportWidthRem = signal(0); // 0 until measured
    const layoutMode = computed((): LayoutMode => {
      const width = viewportWidthRem.value;
      return width > 0 && width < STACKED_BELOW ? "stacked" : "aside";
    });

    const sidenotes = signal(new Map<string, Sidenotes>());

    // Inert stand-in while no file is selected: no editor exists to measure, so its positions stay
    // empty and nothing writes to it.
    const inert = new SidenotesModel(
      { wsId: "", fileId: "", versionId: "" },
      {
        resolvedMarks,
        categories,
        scrollTop,
        viewportHeight,
        layoutMode,
      },
    );

    const current = computed((): Sidenotes => {
      const selection = selected.value;
      if (selection === null || selection.fileId === null) return inert;
      return sidenotes.value.getOrInsertComputed(
        VersionKey.cacheKey(selection),
        () =>
          new SidenotesModel(selection, {
            resolvedMarks,
            categories,
            scrollTop,
            viewportHeight,
            layoutMode,
          }),
      );
    });

    return { current, scrollTop, viewportHeight, viewportWidthRem, layoutMode };
  },
);

export type SidenotesByKey = InstanceType<typeof SidenotesByKeyModel>;
