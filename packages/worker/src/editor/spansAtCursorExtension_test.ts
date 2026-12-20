import { buildEditorFromExtensions } from "@lexical/extension";
import { $createMarkNode, $isMarkNode, $wrapSelectionInMarkNode, MarkNode } from "@lexical/mark";
import { RichTextExtension } from "@lexical/rich-text";
import { assert, assertEquals } from "@std/assert";
import {
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  configExtension,
  defineExtension,
  type LexicalEditor,
  type LexicalNode,
} from "lexical";
import { test } from "vitest";

import { type EditorSelection, EditorSelectionModel } from "#/models/editorSelection.ts";

import { SpansAtCursorExtension } from "./spansAtCursorExtension.ts";

const selection: EditorSelection = new EditorSelectionModel({
  wsId: "",
  fileId: "",
  versionId: "",
});

const testExtension = defineExtension({
  name: "spans-at-cursor-test",
  nodes: () => [MarkNode],
  dependencies: [RichTextExtension, configExtension(SpansAtCursorExtension, { selection })],
});

function createEditor(): LexicalEditor {
  return buildEditorFromExtensions({
    ...testExtension,
    $initialEditorState: undefined,
    namespace: "spans-at-cursor-test",
  });
}

// Build "hello world" with "hello" wrapped in a MarkNode with span `id`.
function buildMarkedEditor(editor: LexicalEditor, id: string): void {
  editor.update(
    () => {
      $getRoot().clear();
      const text = $createTextNode("hello world");
      $getRoot().append($createParagraphNode().append(text));
      const sel = $createRangeSelection();
      sel.anchor.set(text.getKey(), 0, "text");
      sel.focus.set(text.getKey(), 5, "text");
      $wrapSelectionInMarkNode(sel, false, id);
    },
    { discrete: true },
  );
}

// Build "hello world" with "hello" wrapped in a single MarkNode carrying `ids` (outer-first), so
// the innermost selection can be exercised.
function buildMultiIdMark(editor: LexicalEditor, ids: string[]): void {
  editor.update(
    () => {
      $getRoot().clear();
      const text = $createTextNode("hello world");
      $getRoot().append($createParagraphNode().append(text));
      const sel = $createRangeSelection();
      sel.anchor.set(text.getKey(), 0, "text");
      sel.focus.set(text.getKey(), 5, "text");
      $wrapSelectionInMarkNode(sel, false, ids[0], () => $createMarkNode(ids));
    },
    { discrete: true },
  );
}

/**
 * Places a collapsed caret inside the first text node matching `predicate` (offset 1, so it's
 * strictly interior, not a boundary that Lexical might associate with a neighbouring node).
 */
function caretIn(editor: LexicalEditor, predicate: (n: LexicalNode) => boolean): void {
  editor.update(
    () => {
      const node = $getRoot().getAllTextNodes().find(predicate);
      if (node) node.select(1, 1);
    },
    { discrete: true },
  );
}

test("spansAtCursor -- contains the span id when the caret is inside it", () => {
  selection.spanIds.value = new Set();
  const editor = createEditor();
  buildMarkedEditor(editor, "t1");
  caretIn(editor, (n) => n.getParent() !== null && $isMarkNode(n.getParent()));

  assert(selection.spanIds.value.has("t1"));
});

test("spansAtCursor -- empty when the caret is outside any span", () => {
  selection.spanIds.value = new Set();
  selection.innerMarkId.value = null;
  const editor = createEditor();
  buildMarkedEditor(editor, "t2");
  caretIn(editor, (n) => n.getParent() !== null && !$isMarkNode(n.getParent()));

  assertEquals(selection.spanIds.value.size, 0);
  assertEquals(selection.innerMarkId.value, null);
});

test("spansAtCursor -- innerMarkId is the sole id of a single-id segment", () => {
  selection.innerMarkId.value = null;
  const editor = createEditor();
  buildMarkedEditor(editor, "t3");
  caretIn(editor, (n) => n.getParent() !== null && $isMarkNode(n.getParent()));

  assertEquals(selection.innerMarkId.value, "t3");
});

test("spansAtCursor -- innerMarkId is the last (innermost) id on the segment", () => {
  selection.innerMarkId.value = null;
  const editor = createEditor();
  // ids are stored outer-first, so "inner" is the innermost span.
  buildMultiIdMark(editor, ["outer", "inner"]);
  caretIn(editor, (n) => n.getParent() !== null && $isMarkNode(n.getParent()));

  assertEquals(selection.innerMarkId.value, "inner");
  // The full active set still contains both.
  assert(selection.spanIds.value.has("outer"));
  assert(selection.spanIds.value.has("inner"));
});

test("spansAtCursor -- innerMarkId is null when the caret is outside any span", () => {
  selection.innerMarkId.value = "stale";
  const editor = createEditor();
  buildMarkedEditor(editor, "t4");
  caretIn(editor, (n) => n.getParent() !== null && !$isMarkNode(n.getParent()));

  assertEquals(selection.innerMarkId.value, null);
});
