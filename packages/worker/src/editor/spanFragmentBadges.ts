import type { MeasuredFragment, SpanEnd } from "#/models/layout.ts";
import type { MarkOrdinals } from "#/models/marks.ts";
import type { SpanFragmentBadge } from "#/models/sidenotes.ts";

/**
 * The fragment ends where spans end, by the rightmost-per-block rule: a span ends at its last
 * fragment in each badge block. `fragments` are in document order.
 */
export function spanEnds(fragments: ReadonlyArray<MeasuredFragment>): SpanEnd[] {
  const fragmentEndingIds = endingIds(fragments);
  return fragments.flatMap(({ key, end }, i) => {
    const ids = fragmentEndingIds[i];
    return end === null || ids.length === 0 ? [] : [{ key, ...end, ids }];
  });
}

/** Ordinal badges at the span ends: the ordinals of the marks that end there, ascending. */
export function computeSpanFragmentBadges(
  ends: ReadonlyArray<SpanEnd>,
  ordinals: MarkOrdinals,
): SpanFragmentBadge[] {
  return ends.flatMap(({ key, left, top, ids }) => {
    const badgeOrdinals = ordinalsFor(ids, ordinals);
    return badgeOrdinals.length === 0 ? [] : [{ key, left, top, ordinals: badgeOrdinals }];
  });
}

/**
 * Per fragment, the ids whose badge sits there: an id shows on the last fragment of its badge
 * block, so each id survives only when the next fragment of the same badge block stops carrying it.
 * `fragments` must be in document order; fragments of the same span in a block are contiguous in
 * that order, so one neighbor step decides.
 */
export function endingIds(fragments: ReadonlyArray<MeasuredFragment>): string[][] {
  const result: string[][] = [];
  for (let i = 0; i < fragments.length; i++) {
    const { ids, badgeBlockKey } = fragments[i];
    const next = fragments[i + 1];
    const continues = next !== undefined && next.badgeBlockKey === badgeBlockKey ? next.ids : null;
    result.push(ids.filter((id) => !continues?.includes(id)));
  }
  return result;
}

// Ordinals for a fragment's ids, ascending, dropping ids without an ordinal.
export function ordinalsFor(ids: readonly string[], ordinals: MarkOrdinals): number[] {
  return ids
    .map((id) => ordinals.get(id))
    .filter((n): n is number => n !== undefined)
    .toSorted((a, b) => a - b);
}
