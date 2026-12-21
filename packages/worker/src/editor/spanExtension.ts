import type { IndexedText, Span } from "@essayist/core";
import { defineExtension } from "@lexical/extension";
import {
  $createMarkNode,
  $isMarkNode,
  $unwrapMarkNode,
  $wrapSelectionInMarkNode,
  MarkNode,
} from "@lexical/mark";
import { effect, type ReadonlySignal, untracked } from "@preact/signals";
import { assert } from "@std/assert/assert";
import {
  $getNodeByKey,
  $nodesOfType,
  COMMAND_PRIORITY_LOW,
  createCommand,
  HISTORIC_TAG,
  type LexicalCommand,
  type LexicalEditor,
  mergeRegister,
  type NodeKey,
} from "lexical";

import { $createSelection, $restoreSelection, $saveSelection } from "./selection.ts";
import { type IdSpan, segmentSpans } from "./spanSegments.ts";
import { $collectTextNodeSpans, findRange, type TextNodeSpan } from "./textNodeSpans.ts";
import { trackNodeKeys } from "./trackNodeKeys.ts";

export const WRAP_SPANS_TAG = "wrap-spans";

/** Dispatch with a span id to place the caret at that span. */
export const SELECT_SPAN_COMMAND: LexicalCommand<string> = createCommand();

export interface SpansExtensionConfig {
  fileId: string;
  spans: ReadonlySignal<ReadonlyMap<string, Span>>;
  markdown: ReadonlySignal<IndexedText>;
}

export const SpansExtension = defineExtension({
  name: "span",
  nodes: () => [MarkNode],
  // afterRegistration runs after $initialEditorState is committed; the first run of the effect is
  // synchronous, so register() would run it against an empty tree.
  afterRegistration: (editor: LexicalEditor, { fileId, spans, markdown }: SpansExtensionConfig) => {
    const [nodeKeys, disposeTrackNodeKeys] = trackNodeKeys(editor, MarkNode);

    // The editor starts from a state that may still hold MarkNodes
    editor.update(
      () => {
        for (const node of $nodesOfType(MarkNode)) $unwrapMarkNode(node);
      },
      { discrete: true, tag: [WRAP_SPANS_TAG, HISTORIC_TAG] },
    );

    return mergeRegister(
      disposeTrackNodeKeys,

      // Find the MarkNode carrying the span id among the tracked keys and place the caret at its
      // start.
      editor.registerCommand(
        SELECT_SPAN_COMMAND,
        (spanId: string) => {
          editor.focus();
          editor.update(() => {
            for (const key of nodeKeys) {
              const node = $getNodeByKey(key);
              if (node !== null && $isMarkNode(node) && node.getIDs().includes(spanId)) {
                node.selectStart();
                break;
              }
            }
          });
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),

      effect(() => {
        if (!fileId) return;
        const current = Array.from(spans.value, ([id, span]) => ({ id, ...span }));
        // Skip only when there's nothing to do: no spans to wrap and no existing MarkNodes to
        // unwrap.
        if (current.length === 0 && nodeKeys.size === 0) return;

        // `spans` drives the effect: it changes when a debounced resolution pass lands. `markdown`
        // is read untracked: it's the stable offset space for save/restore, since MarkNodes don't
        // change the exported markdown.
        const content = untracked(() => markdown.value.text);

        editor.update(
          () => {
            // A fresh collection of text node spans from the in-flight tree, shared with
            // $applySpans (unwrap preserves keys/text/order, so it stays valid post-unwrap).
            const nodeSpans = $collectTextNodeSpans(content);
            const saved = $saveSelection(nodeSpans);
            $applySpans(current, nodeKeys, nodeSpans);
            $restoreSelection(saved, content);
          },
          { tag: [WRAP_SPANS_TAG, HISTORIC_TAG] },
        );
      }),
    );
  },
});

/**
 * Unwraps existing MarkNodes and wraps the given spans as non-overlapping multi-id segments.
 * `nodeSpans` is collected once by the caller from the in-flight tree before unwrapping (unwrap
 * preserves keys/text/order, so the same span list is valid post-unwrap). Segments are wrapped
 * right-to-left: each wrap splits text nodes but keeps the original key on the left portion, so
 * leftward (not-yet-processed) segments' pre-resolved (key, offset) references stay valid and
 * nothing is collected again per wrap. Runs in a $-context; no selection handling (the caller
 * saves/restores around it).
 */
export function $applySpans(
  spans: ReadonlyArray<IdSpan>,
  nodeKeys: ReadonlySet<NodeKey>,
  nodeSpans: TextNodeSpan[],
): void {
  for (const key of nodeKeys) {
    const node = $getNodeByKey(key);
    assert($isMarkNode(node), `stale mark key ${key}: ${node === null ? "null" : node.getType()}`);
    $unwrapMarkNode(node);
  }

  // No text nodes -> nothing to wrap (e.g. empty document).
  if (nodeSpans.length === 0) return;

  const segments = segmentSpans(spans);
  if (segments.length === 0) return;

  // Resolve every segment against the single span list up front. Right-to-left wrapping (below)
  // keeps these references valid; see the header comment.
  const resolved = segments
    .map((seg) => ({
      seg,
      range: findRange(nodeSpans, { offset: seg.offset, length: seg.length }),
    }))
    .toReversed();

  for (const { seg, range } of resolved) {
    const selection = $createSelection(range);
    // $wrapSelectionInMarkNode always invokes createNode with [id] (the single id argument); ignore
    // that and close over the full id set of the segment so a shared interval becomes a single
    // MarkNode carrying the id of every covering span.
    $wrapSelectionInMarkNode(selection, false, seg.ids[0], () => $createMarkNode(seg.ids));
  }
}
