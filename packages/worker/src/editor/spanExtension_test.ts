import { buildEditorFromExtensions } from "@lexical/extension";
import { $isMarkNode, MarkNode } from "@lexical/mark";
import { $convertToMarkdownString, TRANSFORMERS } from "@lexical/markdown";
import { RichTextExtension } from "@lexical/rich-text";
import { assert, assertEquals } from "@std/assert";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  configExtension,
  defineExtension,
  IS_ITALIC,
  type LexicalEditor,
  type LexicalNode,
} from "lexical";
import { test } from "vitest";

import { $restoreSelection, $saveSelection } from "./selection.ts";
import { $applySpans } from "./spanExtension.ts";
import type { IdSpan } from "./spanSegments.ts";
import { $collectTextNodeSpans, type TextNodeSpan } from "./textNodeSpans.ts";

// Minimal extension that just contributes MarkNode.
const MarkNodeOnly = defineExtension({
  name: "span-node-only",
  nodes: () => [MarkNode],
});

// Registers MarkNode + RichText without the apply effect, so the test can drive $applySpans
// directly with controlled spans.
const testExtension = defineExtension({
  name: "span-apply-test",
  dependencies: [RichTextExtension, configExtension(MarkNodeOnly)],
});

function createEditor(): LexicalEditor {
  return buildEditorFromExtensions({
    ...testExtension,
    $initialEditorState: undefined,
    namespace: "span-apply-test",
  });
}

/** A paragraph with the given text. */
function setParagraph(editor: LexicalEditor, text: string): void {
  editor.update(
    () => {
      $getRoot().clear();
      $getRoot().append($createParagraphNode().append($createTextNode(text)));
    },
    { discrete: true },
  );
}

/** Two paragraphs. */
function setParagraphs(editor: LexicalEditor, a: string, b: string): void {
  editor.update(
    () => {
      $getRoot().clear();
      $getRoot().append(
        $createParagraphNode().append($createTextNode(a)),
        $createParagraphNode().append($createTextNode(b)),
      );
    },
    { discrete: true },
  );
}

interface MarkFragment {
  ids: string[];
  text: string;
}

/** Collects MarkNode fragments in tree order with their id-set and text. */
function collectMarkFragments(editor: LexicalEditor): MarkFragment[] {
  const out: MarkFragment[] = [];
  editor.getEditorState().read(() => {
    function walk(node: LexicalNode): void {
      if ($isMarkNode(node)) {
        out.push({ ids: node.getIDs(), text: node.getTextContent() });
      }
      if ($isElementNode(node)) {
        for (const child of node.getChildren()) walk(child);
      }
    }
    walk($getRoot());
  });
  return out;
}

function exportMarkdown(editor: LexicalEditor): string {
  let md = "";
  editor.getEditorState().read(() => {
    md = $convertToMarkdownString(TRANSFORMERS, $getRoot());
  });
  return md;
}

function collectNodeSpans(editor: LexicalEditor, content: string): TextNodeSpan[] {
  let nodeSpans: TextNodeSpan[] = [];
  editor.getEditorState().read(() => {
    nodeSpans = $collectTextNodeSpans(content);
  });
  return nodeSpans;
}

/** Collects the keys of every MarkNode currently in the tree. */
function collectMarkKeys(editor: LexicalEditor): Set<string> {
  const keys = new Set<string>();
  editor.getEditorState().read(() => {
    function walk(node: LexicalNode): void {
      if ($isMarkNode(node)) keys.add(node.getKey());
      if ($isElementNode(node)) {
        for (const child of node.getChildren()) walk(child);
      }
    }
    walk($getRoot());
  });
  return keys;
}

/**
 * Runs $applySpans inside an editor update with a fresh collection of text node spans (the same
 * shape the real effect uses), tracking existing MarkNode keys so a re-apply unwraps the previous
 * fragments. Returns the resulting fragments.
 */
function applyAndCollect(editor: LexicalEditor, spans: ReadonlyArray<IdSpan>): MarkFragment[] {
  const content = exportMarkdown(editor);
  const nodeSpans = collectNodeSpans(editor, content);
  const nodeKeys = collectMarkKeys(editor);
  editor.update(
    () => {
      $applySpans(spans, nodeKeys, nodeSpans);
    },
    { discrete: true },
  );
  return collectMarkFragments(editor);
}

test("$applySpans -- non-overlapping spans wrap separately", () => {
  const editor = createEditor();
  setParagraph(editor, "AAAAABBBBBCCCCC");
  // "AAAAA" and "CCCCC", gap in the middle.
  const fragments = applyAndCollect(editor, [
    { offset: 0, length: 5, id: "a" },
    { offset: 10, length: 5, id: "c" },
  ]);
  assertEquals(fragments, [
    { ids: ["a"], text: "AAAAA" },
    { ids: ["c"], text: "CCCCC" },
  ]);
});

test("$applySpans -- partial overlap produces a shared multi-id fragment", () => {
  const editor = createEditor();
  setParagraph(editor, "AAAAABBBBBCCCCC");
  // a: [0,8) "AAAAABBB", b: [5,10) "BBBBB" -> overlap on "BBB" [5,8).
  const fragments = applyAndCollect(editor, [
    { offset: 0, length: 8, id: "a" },
    { offset: 5, length: 5, id: "b" },
  ]);
  assertEquals(fragments, [
    { ids: ["a"], text: "AAAAA" },
    { ids: ["a", "b"], text: "BBB" },
    { ids: ["b"], text: "BB" },
  ]);
});

test("$applySpans -- a fully nested span splits the outer into three fragments", () => {
  const editor = createEditor();
  setParagraph(editor, "AAAAABBBBBCCCCC");
  // outer: [0,10) "AAAAABBBBB", inner: [5,10) "BBBBB" (fully inside outer).
  const fragments = applyAndCollect(editor, [
    { offset: 0, length: 10, id: "outer" },
    { offset: 5, length: 5, id: "inner" },
  ]);
  assertEquals(fragments, [
    { ids: ["outer"], text: "AAAAA" },
    { ids: ["outer", "inner"], text: "BBBBB" },
  ]);
  // "CCCCC" is outside both spans and stays unwrapped.
  assertEquals(fragments.map((f) => f.text).join(""), "AAAAABBBBB");
});

test("$applySpans -- identical spans share one fragment with both ids", () => {
  const editor = createEditor();
  setParagraph(editor, "AAAAABBBBBCCCCC");
  const fragments = applyAndCollect(editor, [
    { offset: 0, length: 5, id: "a" },
    { offset: 0, length: 5, id: "b" },
  ]);
  assertEquals(fragments, [{ ids: ["a", "b"], text: "AAAAA" }]);
});

test("$applySpans -- a multi-paragraph span yields one fragment per paragraph", () => {
  const editor = createEditor();
  setParagraphs(editor, "Para one.", "Para two.");
  // exported markdown: "Para one.\n\nPara two." -> "Para one." at 0 (len 9), "Para two." at 11 (len
  // 9). The span covers [0,20): both paragraphs.
  const fragments = applyAndCollect(editor, [{ offset: 0, length: 20, id: "m" }]);
  assertEquals(fragments, [
    { ids: ["m"], text: "Para one." },
    { ids: ["m"], text: "Para two." },
  ]);
});

test("$applySpans -- overlap across a paragraph boundary", () => {
  const editor = createEditor();
  setParagraphs(editor, "Para one.", "Para two.");
  // m1 spans both paragraphs [0,20); m2 sits in the first paragraph [0,5). Segments: [0,5){m1,m2},
  // [5,20){m1}. The second segment crosses into para 2 and produces two fragments.
  const fragments = applyAndCollect(editor, [
    { offset: 0, length: 20, id: "m1" },
    { offset: 0, length: 5, id: "m2" },
  ]);
  assertEquals(fragments, [
    { ids: ["m1", "m2"], text: "Para " },
    { ids: ["m1"], text: "one." },
    { ids: ["m1"], text: "Para two." },
  ]);
});

test("$applySpans -- re-applying unwraps previous spans before wrapping", () => {
  const editor = createEditor();
  setParagraph(editor, "AAAAABBBBBCCCCC");
  applyAndCollect(editor, [{ offset: 0, length: 5, id: "a" }]);
  // Apply again with a different set of spans; the old "a" fragment must be gone.
  const fragments = applyAndCollect(editor, [{ offset: 10, length: 5, id: "c" }]);
  assertEquals(fragments, [{ ids: ["c"], text: "CCCCC" }]);
});

test("$restoreSelection -- collapsed caret keeps its toggled format across a re-wrap", () => {
  const editor = createEditor();
  setParagraph(editor, "AAAAABBBBBCCCCC");

  // Collapsed caret at offset 5 with italic toggled on the selection only.
  editor.update(
    () => {
      const node = $getRoot().getAllTextNodes()[0];
      node.select(5, 5);
      const sel = $getSelection();
      assert($isRangeSelection(sel));
      sel.setFormat(IS_ITALIC);
    },
    { discrete: true },
  );

  // The re-wrap update: save, re-wrap "CCCCC", restore (the real effect).
  const content = exportMarkdown(editor);
  const nodeSpans = collectNodeSpans(editor, content);
  const nodeKeys = collectMarkKeys(editor);
  editor.update(
    () => {
      const saved = $saveSelection(nodeSpans);
      $applySpans([{ offset: 10, length: 5, id: "c" }], nodeKeys, nodeSpans);
      $restoreSelection(saved, content);
    },
    { discrete: true },
  );

  assertEquals(collectMarkFragments(editor), [{ ids: ["c"], text: "CCCCC" }]);

  let anchorOffset = -1;
  let italic = false;
  editor.getEditorState().read(() => {
    const sel = $getSelection();
    if (!$isRangeSelection(sel)) return;
    anchorOffset = sel.anchor.offset;
    italic = sel.hasFormat("italic");
  });
  // Caret still at markdown offset 5, still typing italic.
  assertEquals(anchorOffset, 5);
  assert(italic);
});
