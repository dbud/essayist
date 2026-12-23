import { createModel, type ReadonlySignal, signal } from "@preact/signals";

import type { BlockType } from "#/editor/blockFormat.ts";

import { deepComputed } from "./utils/deepComputed.ts";

export interface CaretRect {
  left: number;
  top: number;
  height: number;
  above?: boolean;
}

function editorSelection() {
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
}

/**
 * Selection state of the open editor, written by its extensions (`ToolbarStateExtension` for the
 * block and format flags, `SpansAtCursorExtension` for the span ids, `CaretExtension` for the caret
 * rect) and read by the toolbar, the caret and the feature models.
 */
export const EditorSelectionModel = createModel(editorSelection);

export type EditorSelection = InstanceType<typeof EditorSelectionModel>;

/** Sink used as the default config for extensions when no model is injected. */
export const defaultEditorSelection: EditorSelection = new EditorSelectionModel();

/** The span ids at the caret of the open editor, innermost first. Changes only when the ids do. */
export function createCaretSpanIds(selection: EditorSelection): ReadonlySignal<readonly string[]> {
  return deepComputed(() => selection.spanIds.value);
}
