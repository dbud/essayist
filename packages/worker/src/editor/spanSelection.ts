import { $isMarkNode, type MarkNode } from "@lexical/mark";
import {
  $findMatchingParent,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  type LexicalNode,
} from "lexical";

/**
 * The MarkNodes "at" the selection anchor, in priority order: the MarkNodes on the ancestor chain
 * of the anchor (innermost first), then any neighbouring MarkNode Lexical normalized the caret onto
 * at a boundary (previous sibling at offset 0, next sibling at offset textLength). Empty when the
 * caret is in no span.
 */
function $markNodesAtSelectionAnchor(): MarkNode[] {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return [];

  const anchor = selection.anchor;
  const node: LexicalNode | null = anchor.getNode();
  const markNodes: MarkNode[] = [];

  let current: LexicalNode | null = node;
  while (current !== null) {
    const markNode: MarkNode | null = $findMatchingParent(current, $isMarkNode);
    if (markNode === null) break;
    markNodes.push(markNode);
    current = markNode.getParent();
  }

  // Edges Lexical normalized to the adjacent text node.
  if ($isTextNode(node)) {
    const offset = anchor.offset;
    const size = node.getTextContentSize();
    if (offset === 0) {
      const prev = node.getPreviousSibling();
      if (prev !== null && $isMarkNode(prev)) markNodes.push(prev);
    }
    if (offset === size) {
      const next = node.getNextSibling();
      if (next !== null && $isMarkNode(next)) markNodes.push(next);
    }
  }

  return markNodes;
}

/**
 * Span ids at the selection anchor, innermost first: the ids of each MarkNode in the order of
 * `$markNodesAtSelectionAnchor`, inner to outer within a node (see `segmentSpans`). Empty when
 * unset.
 */
export function $spanIdsAtSelectionAnchor(): readonly string[] {
  const ids = new Set<string>();
  for (const markNode of $markNodesAtSelectionAnchor()) {
    for (const id of markNode.getIDs().toReversed()) ids.add(id);
  }
  return [...ids];
}
