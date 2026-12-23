import { defineExtension } from "@lexical/extension";
import {
  COMMAND_PRIORITY_LOW,
  type EditorState,
  type LexicalEditor,
  mergeRegister,
  SELECTION_CHANGE_COMMAND,
} from "lexical";

import { defaultEditorSelection } from "#/models/editorSelection.ts";

import { setIfChanged } from "./setIfChanged.ts";
import { $spanIdsAtSelectionAnchor } from "./spanSelection.ts";
import type { SelectionExtensionConfig } from "./toolbarStateExtension.ts";

export const SpansAtCursorExtension = defineExtension({
  name: "spans-at-cursor",
  config: { selection: defaultEditorSelection },
  afterRegistration: (editor: LexicalEditor, { selection }: SelectionExtensionConfig) => {
    // Publish the span ids at the caret into `selection.spanIds`. The active highlighting is
    // rendered by the MarkHighlights overlay, which reads it through the marks model; the <mark>
    // element stays transparent.
    const read = (editorState: EditorState) => {
      editorState.read(() => {
        setIfChanged(selection.spanIds, $spanIdsAtSelectionAnchor());
      });
    };

    read(editor.getEditorState());

    return mergeRegister(
      editor.registerUpdateListener(({ editorState }) => read(editorState)),

      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          read(editor.getEditorState());
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );
  },
});
