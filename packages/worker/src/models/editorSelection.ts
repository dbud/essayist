import { createModel, type ReadonlySignal, signal } from "@preact/signals";

import type { BlockType } from "#/editor/blockFormat.ts";

import { type FileSelection, VersionKey } from "./fileSelection.ts";
import { deepComputed } from "./utils/deepComputed.ts";

export interface CaretRect {
  left: number;
  top: number;
  height: number;
  above?: boolean;
}

/**
 * Per-file editor-selection state, written by the editor extensions (`ToolbarStateExtension`
 * for block/format flags, `SpansAtCursorExtension` for span ids) and read by toolbar/sidebar
 * components. Cached per (workspace, file, version) so each file and view keeps separate toolbar
 * state.
 */
export const EditorSelectionModel = createModel((_key: VersionKey) => {
  const block = signal<BlockType>("normal");
  const bold = signal(false);
  const italic = signal(false);
  const strikethrough = signal(false);
  const code = signal(false);
  const inCodeBlock = signal(false);
  const spanIds = signal<readonly string[]>([]);
  const caretRect = signal<CaretRect | null>(null);
  const selectionActive = signal(false);
  const emptyParagraph = signal(false);
  return {
    block,
    bold,
    italic,
    strikethrough,
    code,
    inCodeBlock,
    spanIds,
    caretRect,
    selectionActive,
    emptyParagraph,
  };
});

export type EditorSelection = InstanceType<typeof EditorSelectionModel>;

/** Sink used as the default config for extensions when no model is injected. */
export const defaultEditorSelection: EditorSelection = new EditorSelectionModel({
  wsId: "",
  fileId: "",
  versionId: "",
});

const cache = new Map<string, EditorSelection>();

export function getEditorSelection(key: VersionKey): EditorSelection {
  return cache.getOrInsertComputed(VersionKey.cacheKey(key), () => new EditorSelectionModel(key));
}

/** The span ids at the caret of the open editor, innermost first. Changes only when the ids do. */
export function createCaretSpanIds(
  selected: ReadonlySignal<FileSelection | null>,
): ReadonlySignal<readonly string[]> {
  return deepComputed(() => {
    const selection = selected.value;
    return selection === null || selection.fileId === null
      ? []
      : getEditorSelection(selection).spanIds.value;
  });
}
