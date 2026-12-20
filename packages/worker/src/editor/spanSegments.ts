import type { Span } from "@essayist/core";

/** A span in markdown offset space, with its id. */
export type IdSpan = Span & { readonly id: string };

/**
 * A maximal non-overlapping interval covering part of the union of all spans, together with the ids
 * of every span that covers it.
 *
 * Overlapping or nested spans become adjacent segments whose id sets encode the overlap, so the
 * editor never has to nest `MarkNode`s -- it wraps each segment in a single `MarkNode` carrying its
 * id set.
 */
export interface SpanSegment {
  offset: number;
  length: number;
  ids: string[];
}

/**
 * Splits a set of (possibly overlapping) spans into maximal non-overlapping segments, each tagged
 * with the id of every span that covers it. Zero-length spans are dropped. The result is sorted by
 * offset, and each segment's `ids` are ordered by the originating span's `(offset, -length, id)` so
 * an outer or earlier span is listed first.
 */
export function segmentSpans(input: ReadonlyArray<IdSpan>): SpanSegment[] {
  const spans: IdSpan[] = [];
  const boundaries = new Set<number>();
  for (const span of input) {
    if (span.length <= 0) continue;
    spans.push(span);
    boundaries.add(span.offset);
    boundaries.add(span.offset + span.length);
  }
  if (spans.length === 0) return [];

  // Deterministic id order within a segment: earlier offset first, then the longer (outer) span
  // first, then id for a stable tiebreak.
  spans.sort((a, b) =>
    a.offset !== b.offset
      ? a.offset - b.offset
      : b.length - a.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  const points = Array.from(boundaries).toSorted((a, b) => a - b);

  const segments: SpanSegment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (end <= start) continue;
    const ids: string[] = [];
    for (const s of spans) {
      if (s.offset <= start && end <= s.offset + s.length) {
        ids.push(s.id);
      }
    }
    if (ids.length > 0) {
      segments.push({ offset: start, length: end - start, ids });
    }
  }
  return segments;
}
