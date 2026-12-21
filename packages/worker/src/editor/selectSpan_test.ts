// @vitest-environment happy-dom
import { IndexedText, type Span } from "@essayist/core";
import { buildEditorFromExtensions } from "@lexical/extension";
import { RichTextExtension } from "@lexical/rich-text";
import { signal } from "@preact/signals";
import { assert, assertEquals } from "@std/assert";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  configExtension,
} from "lexical";
import { expect, test } from "vitest";

import { SELECT_SPAN_COMMAND, SpansExtension } from "./spanExtension.ts";

test("SELECT_SPAN_COMMAND -- goes to the start of a line that a mark splits", async () => {
  const text = "one two three";
  const spans = signal<ReadonlyMap<string, Span>>(new Map());
  const editor = buildEditorFromExtensions({
    name: "select-span-test",
    namespace: "select-span-test",
    dependencies: [
      RichTextExtension,
      configExtension(SpansExtension, {
        fileId: "file",
        spans,
        markdown: signal(new IndexedText(text)),
      }),
    ],
    $initialEditorState: () => {
      $getRoot().append($createParagraphNode().append($createTextNode(text)));
    },
  });
  const root = document.createElement("div");
  root.contentEditable = "true";
  document.body.appendChild(root);
  editor.setRootElement(root);

  spans.value = new Map([
    ["L1", { offset: 0, length: text.length }],
    ["mark", { offset: 4, length: 3 }],
  ]);
  await expect.poll(() => root.querySelectorAll("mark").length).toBe(3);

  const textAtCaret = () =>
    editor.read(() => {
      const selection = $getSelection();
      assert($isRangeSelection(selection));
      assertEquals(selection.anchor.offset, 0);
      return selection.anchor.getNode().getTextContent();
    });
  editor.dispatchCommand(SELECT_SPAN_COMMAND, "mark");
  assertEquals(textAtCaret(), "two");
  editor.dispatchCommand(SELECT_SPAN_COMMAND, "L1");
  assertEquals(textAtCaret(), "one ");
});
