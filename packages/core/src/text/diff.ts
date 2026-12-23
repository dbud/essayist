import { unreachable } from "@std/assert";

import type { IndexedText, TextIndex } from "./indexed.ts";

export interface DiffHunk {
  type: "insert" | "delete" | "replace";
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
  /**
   * Bounds of `oldStart` within repeated text: an insert or delete can move anywhere between them
   * with the same result. Both equal `oldStart` for a replace.
   */
  minOldStart: number;
  maxOldStart: number;
  oldText: string;
  newText: string;
}

// Without the `\s+` alternative, changes to leading whitespace would be invisible to the diff.
const DIFF_TOKEN_REGEX = /(\s+)|(\S+\s*)/g;
const SPACE = /\s/;

/**
 * Diff tokens of a text: its leading whitespace, then each run of non-whitespace with the
 * whitespace after it. They cover the text without gaps, so token `i` is the text from `start(i)`
 * to `start(i + 1)`.
 */
export class DiffTokens {
  readonly #text: string;
  readonly #starts: Int32Array;

  private constructor(text: string, starts: Int32Array) {
    this.#text = text;
    this.#starts = starts;
  }

  static scan(text: string): DiffTokens {
    const starts: number[] = [];
    for (const match of text.matchAll(DIFF_TOKEN_REGEX)) starts.push(match.index);
    starts.push(text.length);
    return new DiffTokens(text, new Int32Array(starts));
  }

  static join(text: string, parts: readonly DiffTokens[]): DiffTokens {
    let total = 1;
    for (const part of parts) total += part.count;
    const starts = new Int32Array(total);
    let count = 0;
    let offset = 0;
    for (const part of parts) {
      // Unless a token starts at `offset`, the first token of a part merges into the last token
      // before it.
      const keepsFirst =
        offset === 0 || (SPACE.test(text[offset - 1]) && !SPACE.test(text[offset]));
      for (let i = keepsFirst ? 0 : 1; i < part.count; i++) {
        starts[count] = offset + part.#starts[i];
        count++;
      }
      offset += part.#text.length;
    }
    starts[count] = text.length;
    return new DiffTokens(text, starts.subarray(0, count + 1));
  }

  get count(): number {
    return this.#starts.length - 1;
  }

  /** The offset of token `i`, or the length of the text when `i` is the count. */
  start(i: number): number {
    return this.#starts[i];
  }

  text(i: number): string {
    return this.#text.slice(this.#starts[i], this.#starts[i + 1]);
  }
}

DiffTokens satisfies TextIndex<DiffTokens>;

/**
 * Diffs `before` against `after`, aligned by tokens. Each hunk covers only the changed characters:
 * the shared start and end of its old and new sides are left out.
 */
export function computeDiff(before: IndexedText, after: IndexedText): DiffHunk[] {
  const oldText = before.text;
  const newText = after.text;
  if (oldText === "" && newText === "") return [];
  if (oldText === "") {
    return [
      {
        type: "insert",
        oldStart: 0,
        oldEnd: 0,
        newStart: 0,
        newEnd: newText.length,
        minOldStart: 0,
        maxOldStart: 0,
        oldText: "",
        newText,
      },
    ];
  }
  if (newText === "") {
    return [
      {
        type: "delete",
        oldStart: 0,
        oldEnd: oldText.length,
        newStart: 0,
        newEnd: 0,
        minOldStart: 0,
        maxOldStart: 0,
        oldText,
        newText: "",
      },
    ];
  }
  if (oldText === newText) return [];

  const oldIds = before.diffIdsOf(before);
  const newIds = before.diffIdsOf(after);

  // Only the tokens between the shared start and the shared end go through Myers.
  const head = commonPrefixLen(oldIds, newIds);
  const tail = commonSuffixLen(oldIds.subarray(head), newIds.subarray(head));
  const ops = myers(
    oldIds.subarray(head, oldIds.length - tail),
    newIds.subarray(head, newIds.length - tail),
  );
  return buildHunks(ops, head, before, after);
}

// Myers compares token ids from the vocabulary of the old text (`IndexedText.diffIdsOf`). It
// returns a flat Int32Array of `[type, oldIdx, newIdx]` triples, with type 0 for equal, 1 for
// insert and 2 for delete, and -1 for the unused index.

const EQ = 0;
const INS = 1;
const DEL = 2;

function myers(a: Int32Array, b: Int32Array): Int32Array {
  const ops: number[] = [];
  diffRec(a, b, 0, 0, ops);
  return Int32Array.from(ops);
}

function diffRec(a: Int32Array, b: Int32Array, aOff: number, bOff: number, ops: number[]): void {
  const n = a.length;
  const m = b.length;
  if (n === 0) {
    for (let j = 0; j < m; j++) ops.push(INS, -1, bOff + j);
    return;
  }
  if (m === 0) {
    for (let i = 0; i < n; i++) ops.push(DEL, aOff + i, -1);
    return;
  }

  const [x, y, u, v] = findMiddleSnake(a, b);

  // The search only fails to split when the middle of the optimal path is a zero-length snake at
  // an endpoint, which happens exactly for a single edit at the very start or end (D <= 1). Recover
  // those directly so the recursion always makes progress; everything else splits cleanly.
  if (x === 0 && y === 0 && u === 0 && v === 0) {
    for (let i = 0; i < n; i++) ops.push(DEL, aOff + i, -1);
    for (let j = 0; j < m; j++) ops.push(INS, -1, bOff + j);
    return;
  }
  // Single edit at the very end: matches are a common prefix, then the trailing edit (a side is
  // empty after the prefix).
  if (x === n && y === m) {
    const p = commonPrefixLen(a, b);
    for (let k = 0; k < p; k++) ops.push(EQ, aOff + k, bOff + k);
    diffRec(a.subarray(p), b.subarray(p), aOff + p, bOff + p, ops);
    return;
  }
  // Single edit at the very start: a leading edit, then a common suffix.
  if (u === 0 && v === 0) {
    const s = commonSuffixLen(a, b);
    diffRec(a.subarray(0, n - s), b.subarray(0, m - s), aOff, bOff, ops);
    for (let k = 0; k < s; k++) {
      ops.push(EQ, aOff + (n - s) + k, bOff + (m - s) + k);
    }
    return;
  }

  // Normal split: left half, the middle snake (matched run), right half.
  diffRec(a.subarray(0, x), b.subarray(0, y), aOff, bOff, ops);
  const snake = u - x; // == v - y
  for (let k = 0; k < snake; k++) ops.push(EQ, aOff + x + k, bOff + y + k);
  diffRec(a.subarray(u), b.subarray(v), aOff + u, bOff + v, ops);
}

/** Find a middle snake: a matched run `(x,y) -> (u,v)` on an optimal edit
 * path, with `a[x..u] == b[y..v]`. Forward search from `(0,0)`, reverse from `(n,m)`, increasing
 * `d` until they overlap. */
function findMiddleSnake(a: Int32Array, b: Int32Array): [number, number, number, number] {
  const n = a.length;
  const m = b.length;
  const delta = n - m;
  const maxD = Math.floor((n + m + 1) / 2);
  // Generous offset/size so every diagonal we touch stays in bounds.
  const off = 2 * (n + m);
  const sz = 4 * (n + m) + 1;
  const vf = new Int32Array(sz);
  const vr = new Int32Array(sz);
  vf[off + 1] = 0;
  vr[off + delta - 1] = n;

  for (let d = 0; d <= maxD; d++) {
    // Forward: extend furthest-reaching x on each diagonal from (0,0).
    for (let k = -d; k <= d; k += 2) {
      const xIn =
        k === -d || (k !== d && vf[off + k + 1] > vf[off + k - 1])
          ? vf[off + k + 1]
          : vf[off + k - 1] + 1;
      let x = xIn;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      vf[off + k] = x;
      // delta odd: forward at distance d meets reverse at distance d-1.
      if (
        delta % 2 !== 0 &&
        d >= 1 &&
        k >= delta - (d - 1) &&
        k <= delta + (d - 1) &&
        x >= vr[off + k]
      ) {
        // Middle snake = the forward snake on diagonal k.
        return [xIn, xIn - k, x, x - k];
      }
    }
    // Reverse: extend furthest-back x on each diagonal from (n,m).
    for (let k = delta + d; k >= delta - d; k -= 2) {
      const xIn =
        k === delta + d || (k !== delta - d && vr[off + k - 1] < vr[off + k + 1])
          ? vr[off + k - 1]
          : vr[off + k + 1] - 1;
      let x = xIn;
      let y = x - k;
      while (x > 0 && y > 0 && a[x - 1] === b[y - 1]) {
        x--;
        y--;
      }
      vr[off + k] = x;
      // delta even: reverse at distance d meets forward at distance d.
      if (delta % 2 === 0 && k >= -d && k <= d && x <= vf[off + k]) {
        // Middle snake = the reverse snake on diagonal k, oriented forward.
        return [x, x - k, xIn, xIn - k];
      }
    }
  }
  return [0, 0, 0, 0];
}

function commonPrefixLen(a: Int32Array, b: Int32Array): number {
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && a[p] === b[p]) p++;
  return p;
}

function commonSuffixLen(a: Int32Array, b: Int32Array): number {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n, m);
  let s = 0;
  while (s < max && a[n - 1 - s] === b[m - 1 - s]) s++;
  return s;
}

/** Hunks of the runs of edits in `ops`. The first op is at token `head` of both texts. */
function buildHunks(
  ops: Int32Array,
  head: number,
  before: IndexedText,
  after: IndexedText,
): DiffHunk[] {
  const oldTokens = before.diffTokens;
  const newTokens = after.diffTokens;
  const hunks: Omit<DiffHunk, "minOldStart" | "maxOldStart">[] = [];
  let oldIndex = head;
  let newIndex = head;
  let i = 0;
  while (i < ops.length) {
    if (ops[i] === EQ) {
      oldIndex++;
      newIndex++;
      i += 3;
      continue;
    }
    const oldFrom = oldIndex;
    const newFrom = newIndex;
    for (; i < ops.length && ops[i] !== EQ; i += 3) {
      if (ops[i] === DEL) oldIndex++;
      else if (ops[i] === INS) newIndex++;
      else unreachable(`buildHunks: unknown op type ${ops[i]}`);
    }
    let oldStart = oldTokens.start(oldFrom);
    let oldEnd = oldTokens.start(oldIndex);
    let newStart = newTokens.start(newFrom);
    let newEnd = newTokens.start(newIndex);
    while (
      oldStart < oldEnd &&
      newStart < newEnd &&
      before.text[oldStart] === after.text[newStart]
    ) {
      oldStart++;
      newStart++;
    }
    while (
      oldStart < oldEnd &&
      newStart < newEnd &&
      before.text[oldEnd - 1] === after.text[newEnd - 1]
    ) {
      oldEnd--;
      newEnd--;
    }
    hunks.push({
      type: oldStart === oldEnd ? "insert" : newStart === newEnd ? "delete" : "replace",
      oldStart,
      oldEnd,
      newStart,
      newEnd,
      oldText: before.text.slice(oldStart, oldEnd),
      newText: after.text.slice(newStart, newEnd),
    });
  }
  return hunks.map((hunk, k) => {
    const prev = k > 0 ? hunks[k - 1] : undefined;
    const next = k < hunks.length - 1 ? hunks[k + 1] : undefined;
    const [left, right] =
      hunk.type === "insert"
        ? slack(
            after.text,
            hunk.newStart,
            hunk.newEnd,
            prev?.newEnd ?? 0,
            next?.newStart ?? after.text.length,
          )
        : hunk.type === "delete"
          ? slack(
              before.text,
              hunk.oldStart,
              hunk.oldEnd,
              prev?.oldEnd ?? 0,
              next?.oldStart ?? before.text.length,
            )
          : [0, 0];
    return { ...hunk, minOldStart: hunk.oldStart - left, maxOldStart: hunk.oldStart + right };
  });
}

/**
 * Returns the left and right slide distances of the edit at `[from, to)` of `text`, between `min`
 * and `max`. The edit can pass a character equal to the character at its other end.
 */
function slack(text: string, from: number, to: number, min: number, max: number): [number, number] {
  let left = 0;
  while (from - left > min && text[from - left - 1] === text[to - left - 1]) left++;
  let right = 0;
  while (to + right < max && text[from + right] === text[to + right]) right++;
  return [left, right];
}
