import { buildEditorFromExtensions } from "@lexical/extension";
import { RichTextExtension } from "@lexical/rich-text";
import { assertEquals } from "@std/assert";
import { configExtension, defineExtension } from "lexical";
import { test } from "vitest";

import { EditorSelectionModel } from "#/models/editorSelection.ts";

import { CaretExtension } from "./caretExtension.ts";

test("caret -- a new editor starts with no caret", () => {
  const selection = new EditorSelectionModel();
  selection.caretRect.value = { left: 10, top: 20, height: 16 };
  const editor = buildEditorFromExtensions(
    defineExtension({
      name: "caret-test",
      dependencies: [RichTextExtension, configExtension(CaretExtension, { selection })],
    }),
  );
  assertEquals(selection.caretRect.value, null);
  editor.dispose();
});
