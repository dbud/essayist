import { computed, createModel, type ReadonlySignal } from "@preact/signals";

import { getEditorSelection } from "./editorSelection.ts";
import type { FileSelection } from "./fileSelection.ts";
import type { Spans } from "./spans.ts";

/** The marks of the open editor, picked out of its spans. */
export const MarksModel = createModel(
  (selected: ReadonlySignal<FileSelection | null>, spans: Spans) => {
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

    return { activeMarkIds, innerMarkId };
  },
);

export type Marks = InstanceType<typeof MarksModel>;
