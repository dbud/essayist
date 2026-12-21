import type { Span } from "@essayist/core";
import { $isMarkNode } from "@lexical/mark";
import { $getNodeByKey, $getRoot, type LexicalEditor, type NodeKey } from "lexical";

import type { MeasuredBlock, MeasuredFragment, SpanStart } from "#/models/layout.ts";

import { $badgeBlockOf, $marginBlockOf } from "./blocks.ts";
import { contentEndRect, hasRect, textPointTop, type MeasureContext } from "./domMeasure.ts";
import { editorStateToMarkdown } from "./markdown.ts";
import { $collectTextNodeSpans, findPosition, type TextNodeSpan } from "./textNodeSpans.ts";

export interface SpanFragment {
  el: HTMLElement;
  ids: string[];
  top: number;
  key: NodeKey;
  badgeBlockKey: NodeKey; // this fragment's visual container, per $badgeBlockOf
}

export interface SpanPoint {
  id: string;
  key: NodeKey;
  top: number;
}

const beforeSpacer = (el: HTMLElement): number =>
  Number.parseFloat(el.style.getPropertyValue("--block-spacer-before")) || 0;
const afterSpacer = (el: HTMLElement): number =>
  Number.parseFloat(el.style.getPropertyValue("--block-spacer-after")) || 0;

// Document-order comparator for fragments, by their elements' DOM position.
function byDocumentPosition(a: SpanFragment, b: SpanFragment): number {
  if (a.el === b.el) return 0;
  return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/** Points of the zero-length spans. */
export function collectPoints(
  editor: LexicalEditor,
  ctx: MeasureContext,
  spans: ReadonlyMap<string, Span>,
): SpanPoint[] {
  const zeroSpans = [...spans].filter(([, span]) => span.length === 0);
  if (zeroSpans.length === 0) return [];
  const state = editor.getEditorState();
  const content = editorStateToMarkdown(state).text;
  let nodeSpans: TextNodeSpan[] = [];
  // An empty file places its zero-length spans at the first block.
  let fallbackKey = "";
  state.read(() => {
    nodeSpans = $collectTextNodeSpans(content);
    if (nodeSpans.length === 0)
      fallbackKey = $getRoot().getFirstChild()?.getKey() ?? $getRoot().getKey();
  });
  const points: SpanPoint[] = [];
  for (const [id, { offset }] of zeroSpans) {
    const pos = findPosition(nodeSpans, offset);
    const key = pos?.key ?? fallbackKey;
    const el = editor.getElementByKey(key);
    if (el === null) continue;
    const top = textPointTop(ctx, el, pos?.offset ?? 0);
    if (top === null) continue;
    points.push({ id, key, top });
  }
  return points;
}

export function collectFragments(
  editor: LexicalEditor,
  nodeKeys: ReadonlySet<NodeKey>,
): SpanFragment[] {
  const collected: SpanFragment[] = [];
  editor.getEditorState().read(() => {
    for (const key of nodeKeys) {
      const node = $getNodeByKey(key);
      if (!$isMarkNode(node)) continue;
      const el = editor.getElementByKey(key);
      if (el === null) continue;
      collected.push({
        el,
        ids: node.getIDs(),
        top: el.offsetTop,
        key,
        badgeBlockKey: $badgeBlockOf(key),
      });
    }
  });
  return collected.toSorted(byDocumentPosition);
}

/** The fragments as plain data in editor column coordinates: their line boxes and text ends. */
export function measureFragments(
  fragments: ReadonlyArray<SpanFragment>,
  { containerRect, doc }: MeasureContext,
): MeasuredFragment[] {
  return fragments.map(({ el, ids, key, badgeBlockKey }) => {
    const end = contentEndRect(el, doc);
    return {
      ids,
      key,
      badgeBlockKey,
      lines: Array.from(el.getClientRects(), (line) => ({
        left: line.left - containerRect.left,
        top: line.top - containerRect.top,
        width: line.width,
        height: line.height,
      })),
      end: hasRect(end)
        ? { left: end.right - containerRect.left, top: end.top - containerRect.top }
        : null,
    };
  });
}

/**
 * The margin blocks that the fragments and points touch, by ascending top, with their spacers; and
 * for each span id, its top-most line and the block of that line.
 */
export function collectBlocks(
  editor: LexicalEditor,
  fragments: ReadonlyArray<SpanFragment>,
  points: ReadonlyArray<SpanPoint>,
): { blocks: MeasuredBlock[]; starts: Map<string, SpanStart> } {
  const blocksByKey = new Map<NodeKey, MeasuredBlock>();
  const starts = new Map<string, SpanStart>();
  editor.getEditorState().read(() => {
    const place = (ids: readonly string[], key: NodeKey, top: number) => {
      const blockKey = $marginBlockOf(key);
      if (blockKey === null) return;
      if (!blocksByKey.has(blockKey)) {
        const el = editor.getElementByKey(blockKey);
        if (el === null) return;
        const before = beforeSpacer(el);
        const after = afterSpacer(el);
        blocksByKey.set(blockKey, {
          key: blockKey,
          top: el.offsetTop,
          height: el.offsetHeight - before - after,
          before,
          after,
        });
      }
      for (const id of ids) {
        const prev = starts.get(id);
        if (prev === undefined || top < prev.top) starts.set(id, { top, blockKey });
      }
    };
    for (const { ids, key, top } of fragments) place(ids, key, top);
    for (const { id, key, top } of points) place([id], key, top);
  });
  return { blocks: [...blocksByKey.values()].toSorted((a, b) => a.top - b.top), starts };
}
