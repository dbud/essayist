import type { Anchor } from "./anchor.ts";
import { trimContextSeparators, wordEdges } from "./context.ts";
import { computeDiff, type DiffHunk } from "./diff.ts";
import type { IndexedText } from "./indexed.ts";
import type { Span } from "./span.ts";
import { wordTokens } from "./words.ts";

/** Default fuzzy threshold for matching context (Phase 2). */
export const DEFAULT_CONTEXT_FUZZY_THRESHOLD = 0.8;

/** Multiplier for the word count of an anchor, to determine the search radius. */
export const DEFAULT_SEARCH_RADIUS_MULTIPLIER = 2;

/** Minimum search radius, in tokens (words). */
export const DEFAULT_MIN_SEARCH_RADIUS = 60;

/** A span on the text of its anchor in the new content. */
export type FoundSpan = Span & { readonly status: "found" };

/** A zero-length span at the best guess of where the text of its anchor was. */
export interface LostSpan {
  readonly status: "lost";
  readonly offset: number;
  readonly length: 0;
}

export type TrackedSpan = FoundSpan | LostSpan;

export interface ResolveOptions {
  contextFuzzyThreshold?: number;
  searchRadiusMultiplier?: number;
  minSearchRadius?: number;
}

/**
 * Finds each anchor of `before` in `after`, under the same key. An anchor with no edit across
 * its edges moves by the edits before it and grows or shrinks by the edits inside it. Any other
 * anchor is searched for by its text and context, and is lost when they are gone. Passing the same
 * `before` again reuses its diff tokens.
 */
export function resolveAnchors<K>(
  anchors: ReadonlyMap<K, Anchor>,
  before: IndexedText,
  after: IndexedText,
  options?: ResolveOptions,
): Map<K, TrackedSpan> {
  if (before.text === "" || before.text === after.text) {
    return mapValues(anchors, ({ offset, length }) => ({ offset, length, status: "found" }));
  }
  if (anchors.size === 0) return new Map();

  const hunks = computeDiff(before, after);
  return mapValues(anchors, (anchor) => {
    const [exact, offset, length] = mapOffset(anchor, hunks);
    return exact
      ? { offset, length, status: "found" }
      : fuzzyResolve(anchor, after, offset, options);
  });
}

function mapValues<K, V, W>(map: ReadonlyMap<K, V>, f: (value: V) => W): Map<K, W> {
  return new Map(Array.from(map, ([key, value]) => [key, f(value)]));
}

function mapOffset(anchor: Anchor, hunks: DiffHunk[]): [boolean, number, number] {
  const start = anchor.offset;
  const end = anchor.offset + anchor.length;
  let offsetDelta = 0;
  let lengthDelta = 0;
  for (const hunk of hunks) {
    if (end <= hunk.oldStart) {
      break;
    }
    if (start < hunk.oldEnd && end > hunk.oldStart) {
      // The anchor overlaps this hunk.
      //
      // If the hunk is contained within the anchor (allowing boundary contact, but strictly
      // contained on at least one side), the edit is inside the anchor: keep the offset and adjust
      // length. A hunk that exactly equals the anchor is NOT treated as inside -- that case (the
      // whole text of the anchor was replaced) is left to fuzzy matching.
      const hunkIsInside =
        start <= hunk.oldStart &&
        end >= hunk.oldEnd &&
        (start < hunk.oldStart || end > hunk.oldEnd);
      if (!hunkIsInside) {
        // An edge of the anchor is at or inside the hunk -- go fuzzy.
        const oldLength = hunk.oldEnd - hunk.oldStart;
        const ratio = oldLength > 0 ? (start - hunk.oldStart) / oldLength : 0;
        const estimatedOffset = hunk.newStart + Math.round(ratio * (hunk.newEnd - hunk.newStart));
        return [false, estimatedOffset, 0];
      }
      // Hunk is inside the anchor -- offset stays, length adjusts by the net length change of the
      // hunk itself.
      lengthDelta += hunk.newEnd - hunk.newStart - (hunk.oldEnd - hunk.oldStart);
      continue;
    }
    // Hunk is before the anchor -- accumulate its net length change.
    offsetDelta += hunk.newEnd - hunk.newStart - (hunk.oldEnd - hunk.oldStart);
  }
  return [true, start + offsetDelta, anchor.length + lengthDelta];
}

/**
 * Resolves an anchor by fuzzy matching when the diff-based offset mapping is not exact (the anchor
 * overlaps a changed region).
 *
 * Strategy:
 *
 * 1. Search for the selected text itself near the expected offset. If found, done.
 * 2. Search for before/after context. If one exists but failed to match, the neighborhood is
 *    gone -- lost. Otherwise compute the anchor region [start, end) from matched contexts.
 * 3. Full-content scan for the selected text. If found at a different location, the text was
 *    moved -- resolve there.
 * 4. If nothing found anywhere, the anchor is lost. Otherwise resolve to [start, end) (may be
 *    zero-length if the text was deleted).
 */
function fuzzyResolve(
  anchor: Anchor,
  text: IndexedText,
  expectedNewOffset: number,
  options?: ResolveOptions,
): TrackedSpan {
  const {
    contextFuzzyThreshold = DEFAULT_CONTEXT_FUZZY_THRESHOLD,
    searchRadiusMultiplier = DEFAULT_SEARCH_RADIUS_MULTIPLIER,
    minSearchRadius = DEFAULT_MIN_SEARCH_RADIUS,
  } = options ?? {};

  // Search radius is in word units, scaled by the word count of the anchor.
  const anchorWords =
    wordTokens(anchor.beforeContext).length +
    wordTokens(anchor.selectedText).length +
    wordTokens(anchor.afterContext).length;
  const radiusTokens = Math.max(minSearchRadius, searchRadiusMultiplier * anchorWords);

  // Phase 1: find the selected text exactly near the expected offset.
  const selectedOffset = text.findExactInTokenWindow(anchor.selectedText, {
    near: expectedNewOffset,
    withinTokens: radiusTokens,
  });
  if (selectedOffset !== null) {
    return { offset: selectedOffset, length: anchor.selectedText.length, status: "found" };
  }

  // Phase 2: anchor via before/after context (token multiset fuzzy).
  //
  // Boundaries are snapped to word edges so the resolved selectedText does not pick up surrounding
  // separators: - before: the selection starts at nextOffset (the word after the beforeContext).
  // - after: the selection ends at startOffset (the afterContext's first word); the separators
  // between the selection and that word stay in the gap and are trimmed below (the original
  // selectedText decides whether trailing punctuation belongs to the selection or to the
  // afterContext).
  function matchContext(
    context: string,
    near: number,
    side: "before" | "after",
  ): { startOffset: number; nextOffset: number } | null {
    if (context.length === 0) return null;
    const match = text.words.findFuzzyInTokenWindow(context, {
      near,
      withinTokens: radiusTokens,
      threshold: contextFuzzyThreshold,
      side,
    });
    if (!match) return null;
    return { startOffset: match.startOffset, nextOffset: match.nextOffset };
  }

  const beforeResult = matchContext(anchor.beforeContext, expectedNewOffset, "before");
  const afterResult = matchContext(
    anchor.afterContext,
    // Anchor the after-context search at the end of the before match, else at the original
    // estimate.
    beforeResult?.nextOffset ?? expectedNewOffset,
    "after",
  );

  // A single context exists but failed -- neighborhood is gone, the anchor is lost.
  if (
    (anchor.beforeContext.length > 0 && !beforeResult) ||
    (anchor.afterContext.length > 0 && !afterResult)
  ) {
    return {
      offset: beforeResult?.nextOffset ?? afterResult?.startOffset ?? expectedNewOffset,
      length: 0,
      status: "lost",
    };
  }

  // Both contexts matched but in reversed order (afterContext sits before beforeContext): the
  // neighborhood structure is gone, the anchor is lost. Abutting contexts (afterStart == beforeEnd)
  // are still valid and give a zero-length found span.
  const beforeEnd = beforeResult?.nextOffset;
  const afterStart = afterResult?.startOffset;
  if (beforeEnd != null && afterStart != null && afterStart < beforeEnd) {
    return { offset: beforeEnd, length: 0, status: "lost" };
  }

  const start = beforeEnd ?? 0;
  const end = afterStart ?? text.text.length;

  // Phase 3: full-content scan for the selected text (it may have moved).
  const nearestOffset = text.findExactNear(anchor.selectedText, expectedNewOffset);
  // Nothing found anywhere -- lost.
  if (!beforeResult && !afterResult && nearestOffset === null) {
    return { offset: anchor.offset, length: 0, status: "lost" };
  }

  // Full-content scan found the text elsewhere -- take the nearest occurrence.
  if (nearestOffset !== null) {
    return { offset: nearestOffset, length: anchor.selectedText.length, status: "found" };
  }

  // Resolve to [start, end), trimming surrounding separators that belong to the contexts rather
  // than the selection. Whitespace is always trimmed; punctuation is trimmed only on a side where
  // the original selectedText starts/ends with a word character (so a selection that genuinely
  // includes trailing punctuation keeps it).
  const raw = text.text.slice(start, end);
  const { startsWithWord, endsWithWord } = wordEdges(anchor.selectedText);
  const trimmed = trimContextSeparators(raw, startsWithWord, endsWithWord);
  // If the selected text was deleted (empty gap), only treat it as a zero-length found span when
  // BOTH contexts matched and abut -- that confidently locates where the text was. With a single
  // context (the other empty or missing), the selection is just gone: lost.
  if (trimmed.text.length === 0 && !(beforeResult && afterResult)) {
    return { offset: start + trimmed.leading, length: 0, status: "lost" };
  }
  return { offset: start + trimmed.leading, length: trimmed.text.length, status: "found" };
}
