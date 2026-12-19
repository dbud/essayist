import type { TextIndex } from "./indexed.ts";
import { createTokenizer, tokenOffsets } from "./tokenizer.ts";

const WORD_REGEX = /[\p{L}\p{N}]+/gu;

export const wordTokens = createTokenizer(WORD_REGEX);

/**
 * Word-multiset similarity for context anchoring: |A intersect B| / max(|A|, |B|) over word
 * frequencies.
 *
 * Order-insensitive (a clause reorder still matches as long as the word set survives). Normalizing
 * by the longer length means a window scores 1 only if it contains the whole pattern.
 */
export function tokenDiceSimilarity(a: string[], b: string[]): number {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return 1;
  if (n === 0 || m === 0) return 0;

  const freqA = new Map<string, number>();
  for (const w of a) freqA.set(w, (freqA.get(w) ?? 0) + 1);
  const freqB = new Map<string, number>();
  for (const w of b) freqB.set(w, (freqB.get(w) ?? 0) + 1);

  let intersection = 0;
  for (const [w, ca] of freqA) {
    const cb = freqB.get(w);
    if (cb) intersection += Math.min(ca, cb);
  }
  return intersection / Math.max(n, m);
}

export interface TokenFuzzyMatch {
  /** Char offset of the first word in the matched window. */
  startOffset: number;
  /** Char offset of the next word after the match (end of text if none). */
  nextOffset: number;
  score: number;
}

/** The words of a text, with search and context capture in word units. */
export class Words {
  readonly #text: string;
  /** Word `i` spans `[#starts[i], #ends[i])`. */
  readonly #starts: Int32Array;
  readonly #ends: Int32Array;

  private constructor(text: string, starts: Int32Array, ends: Int32Array) {
    this.#text = text;
    this.#starts = starts;
    this.#ends = ends;
  }

  static scan(text: string): Words {
    const { starts, ends } = tokenOffsets(WORD_REGEX, text);
    return new Words(text, starts, ends);
  }

  static join(text: string, parts: readonly Words[]): Words {
    let total = 0;
    for (const part of parts) total += part.#starts.length;
    const starts = new Int32Array(total);
    const ends = new Int32Array(total);
    let count = 0;
    let offset = 0;
    for (const part of parts) {
      let i = 0;
      // A word at the start of a part continues a word at the end of the text before it.
      const continues = count > 0 && ends[count - 1] === offset;
      if (continues && part.#starts.length > 0 && part.#starts[0] === 0) {
        ends[count - 1] = offset + part.#ends[0];
        i = 1;
      }
      for (; i < part.#starts.length; i++) {
        starts[count] = offset + part.#starts[i];
        ends[count] = offset + part.#ends[i];
        count++;
      }
      offset += part.#text.length;
    }
    return new Words(text, starts.subarray(0, count), ends.subarray(0, count));
  }

  /**
   * The span of the `withinTokens` words on each side of the word nearest `near`, or the whole text
   * when there are no words.
   */
  windowAround(near: number, withinTokens: number): [start: number, end: number] {
    const center = this.#nearestTokenIndex(near);
    const windowStart = Math.max(0, center - withinTokens);
    const windowEnd = Math.min(this.#starts.length, center + withinTokens + 1);
    if (windowEnd <= windowStart) return [0, this.#text.length];
    return [this.#starts[windowStart], this.#ends[windowEnd - 1]];
  }

  /**
   * Find the token window near `near` whose word multiset best matches `pattern`, scored by word-
   * multiset (token-dice) similarity: order- insensitive and indifferent to punctuation/whitespace.
   * A window matching the pattern in order scores 1. `side` selects which window edge anchors
   * the distance tiebreak: "before" uses the trailing edge (nextOffset), "after" the leading edge
   * (startOffset).
   */
  findFuzzyInTokenWindow(
    pattern: string,
    {
      near,
      withinTokens,
      threshold,
      side,
    }: {
      near: number;
      withinTokens: number;
      threshold: number;
      side: "before" | "after";
    },
  ): TokenFuzzyMatch | null {
    const pWords = wordTokens(pattern);
    if (pWords.length === 0) return null;
    const pTexts = pWords.map((t) => t.text);
    const plen = pTexts.length;

    const centerTokenIndex = this.#nearestTokenIndex(near);
    const windowStart = Math.max(0, centerTokenIndex - withinTokens);
    const windowEnd = Math.min(this.#starts.length, centerTokenIndex + withinTokens + 1);
    if (windowEnd - windowStart < plen) return null;
    const texts: string[] = [];
    for (let i = windowStart; i < windowEnd; i++) {
      texts.push(this.#text.slice(this.#starts[i], this.#ends[i]));
    }

    // Distance (in token indices) from the gap-facing edge of the window to center. The gap- facing
    // edge is the edge facing the selection: - "before" (beforeContext, sits left of the selection)
    // faces it on its RIGHT edge = the word after the window. - "after" (afterContext, sits right
    // of the selection) faces it on its LEFT edge = the first word of the window. Anchoring on the
    // gap-facing edge stops the window from drifting toward the mark and dropping the far words of
    // the context.
    const boundaryDist = (i: number, len: number): number => {
      const leftIdx = i;
      const rightIdx = Math.min(i + len, this.#starts.length);
      const boundaryIdx = side === "before" ? rightIdx : leftIdx;
      return Math.abs(boundaryIdx - centerTokenIndex);
    };

    const buildMatch = (i: number, len: number, score: number): TokenFuzzyMatch => {
      return {
        startOffset: this.#starts[i],
        nextOffset: i + len < this.#starts.length ? this.#starts[i + len] : this.#text.length,
        score,
      };
    };

    let best: TokenFuzzyMatch | null = null;
    let bestDist = Infinity;
    let bestExact = false;

    // A single pass over plen-token windows. Each window is scored 1 if it matches the pattern
    // in order, else its word-multiset similarity. Ties prefer an in-order match over a reordered
    // multiset match, then the window whose gap-facing edge is nearest center.
    const consider = (i: number, score: number, isExact: boolean) => {
      if (score < threshold) return;
      const dist = boundaryDist(i, plen);
      if (
        !best ||
        score > best.score ||
        (score === best.score && isExact && !bestExact) ||
        (score === best.score && isExact === bestExact && dist < bestDist)
      ) {
        best = buildMatch(i, plen, score);
        bestDist = dist;
        bestExact = isExact;
      }
    };

    for (let i = windowStart; i + plen <= windowEnd; i++) {
      let isExact = true;
      // oxlint-disable-next-line unicorn/no-new-array -- preallocated, filled by index below
      const wTexts = new Array<string>(plen);
      for (let k = 0; k < plen; k++) {
        const w = texts[i - windowStart + k];
        wTexts[k] = w;
        if (w !== pTexts[k]) isExact = false;
      }
      consider(i, isExact ? 1 : tokenDiceSimilarity(pTexts, wTexts), isExact);
    }

    return best;
  }

  /**
   * Capture text before `anchor` (the selection start) as whole words. Reaches back `span` chars
   * to `anchor - span`, then snaps outward to the word start at or before that point, so the window
   * starts on a word boundary and never splits a word at the left edge. A word straddling `anchor
   * - span` is included in full. If no word start is that far back (selection near the document
   * start), the window runs to the start of the text.
   */
  captureBeforeContext(anchor: number, span: number): string {
    if (anchor <= 0) return "";
    const target = anchor - span;
    const before = firstIndex(this.#starts, (start) => start > target) - 1;
    return this.#text.slice(before >= 0 ? this.#starts[before] : 0, anchor);
  }

  /**
   * Capture text after `anchor` (the selection end) as whole words. Reaches forward `span` chars to
   * `anchor + span`, then snaps outward to the word end at or after that point, so the window ends
   * on a word boundary. A word straddling `anchor + span` is included in full. If no word end is
   * that far (selection near the document end), the window runs to the end of the text.
   */
  captureAfterContext(anchor: number, span: number): string {
    const n = this.#text.length;
    if (anchor >= n) return "";

    const target = anchor + span;
    const after = firstIndex(this.#ends, (end) => end >= target);
    return this.#text.slice(anchor, after < this.#ends.length ? this.#ends[after] : n);
  }

  #nearestTokenIndex(charOffset: number): number {
    const starts = this.#starts;
    if (starts.length === 0) return 0;
    const lo = Math.min(
      firstIndex(starts, (start) => start >= charOffset),
      starts.length - 1,
    );
    let best = lo;
    if (lo > 0) {
      const dLo = Math.abs(starts[lo] - charOffset);
      const dPrev = Math.abs(starts[lo - 1] - charOffset);
      if (dPrev <= dLo) best = lo - 1;
    }
    return best;
  }
}

Words satisfies TextIndex<Words>;

/**
 * The first index `i` with `isPast(sorted[i])`, or the length of `sorted` when there is none.
 * `isPast` must hold for every value after that one.
 */
function firstIndex(sorted: Int32Array, isPast: (value: number) => boolean): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (isPast(sorted[middle])) high = middle;
    else low = middle + 1;
  }
  return low;
}
