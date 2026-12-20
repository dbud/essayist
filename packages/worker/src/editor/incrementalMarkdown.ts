import { IndexedText } from "@essayist/core";
import { $convertToMarkdownString, TRANSFORMERS } from "@lexical/markdown";
import {
  $isParagraphNode,
  $isTextNode,
  type EditorState,
  type ElementNode,
  type LexicalNode,
} from "lexical";

import { BlockFold, type Monoid } from "./incrementalBlocks.ts";

const EMPTY_LINE = /^\s{0,3}$/;

// Mirrors Lexical's internal isEmptyParagraph for the join separator logic.
function $isEmptyParagraph(node: LexicalNode | null | undefined): boolean {
  if (!$isParagraphNode(node)) return false;
  const first = node.getFirstChild();
  return (
    first == null ||
    (node.getChildrenSize() === 1 && $isTextNode(first) && EMPTY_LINE.test(first.getTextContent()))
  );
}

// `$convertToMarkdownString` treats its node as a container and serializes the children as top-
// level blocks, so passing a block directly yields "". Wrap it as the sole child of a root-like
// node to get the per-block string. Relies on createMarkdownExport only reading node.getChildren()
// on the arg.
function $serializeBlock(block: LexicalNode): string {
  const wrapper = { getChildren: () => [block] } as unknown as ElementNode;
  return $convertToMarkdownString(TRANSFORMERS, wrapper);
}

// Per-block value: the serialized markdown plus the empty-paragraph flag, so the separator logic
// can run in combine without reading live nodes at fold time.
interface MarkdownBlock {
  markdown: IndexedText;
  empty: boolean;
}

const NO_BLOCKS: MarkdownBlock = { markdown: new IndexedText(""), empty: true };
const LINE_BREAK = new IndexedText("\n");
const PARAGRAPH_BREAK = new IndexedText("\n\n");

// Concatenation with the separators of createMarkdownExport: double newline between two non-empty
// blocks, single newline otherwise.
function joinBlocks(blocks: readonly MarkdownBlock[]): MarkdownBlock {
  const parts: IndexedText[] = [];
  let prev: MarkdownBlock | undefined;
  for (const block of blocks) {
    if (prev) parts.push(!prev.empty && !block.empty ? PARAGRAPH_BREAK : LINE_BREAK);
    parts.push(block.markdown);
    prev = block;
  }
  return prev ? { markdown: IndexedText.join(parts), empty: prev.empty } : NO_BLOCKS;
}

const markdownMonoid: Monoid<MarkdownBlock> = {
  identity: NO_BLOCKS,
  combine: (a, b) => {
    if (a === NO_BLOCKS) return b;
    if (b === NO_BLOCKS) return a;
    return joinBlocks([a, b]);
  },
  combineAll: joinBlocks,
};

export const markdownFold = new BlockFold<MarkdownBlock>({
  monoid: markdownMonoid,
  compute: (block) => ({
    markdown: new IndexedText($serializeBlock(block)),
    empty: $isEmptyParagraph(block),
  }),
});

/** Convert an EditorState to markdown, using the incremental cache when warm. */
export function editorStateToMarkdown(state: EditorState): IndexedText {
  return markdownFold.read(state).markdown;
}
