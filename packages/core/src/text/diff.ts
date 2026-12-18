import { unreachable } from "@std/assert";

import { createTokenizer, type Token } from "./tokenizer.ts";

export interface DiffHunk {
  type: "insert" | "delete" | "replace";
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
  oldText: string;
  newText: string;
}

// The \s+ alternative captures leading whitespace; without it \S+\s* would skip it and leading-
// whitespace changes would be invisible to the diff. Punctuation stays attached to the word. The
// tokens cover the text without gaps, which `buildHunks` relies on.
const DIFF_TOKEN_REGEX = /(\s+)|(\S+\s*)/g;

const tokenize = createTokenizer(DIFF_TOKEN_REGEX);

// Two interchangeable Myers implementations share the encode/decode boundary (tokens -> integer ids
// -> flat op Int32Array -> hunks): the pure-JS `jsMyers` (default) and a faster Rust implementation
// injected via `setMyers`. `diff.ts` never imports the Rust crate, so the browser bundle only pulls
// in the wasm glue when it's explicitly enabled.
export type MyersFn = (oldTokenIds: Int32Array, newTokenIds: Int32Array) => Int32Array;

let myersFn: MyersFn = jsMyers;

/** Install the Myers fn (defaults to `jsMyers`). */
export function setMyers(fn: MyersFn): void {
  myersFn = fn;
}

/** Compute a token-level diff between two texts. */
export function computeDiff(oldText: string, newText: string): DiffHunk[] {
  return computeDiffWith(oldText, newText, myersFn);
}

/** Compute a token-level diff with an explicit Myers fn. */
export function computeDiffWith(oldText: string, newText: string, fn: MyersFn): DiffHunk[] {
  if (oldText === "" && newText === "") return [];
  if (oldText === "") {
    return [
      {
        type: "insert",
        oldStart: 0,
        oldEnd: 0,
        newStart: 0,
        newEnd: newText.length,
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
        oldText,
        newText: "",
      },
    ];
  }
  if (oldText === newText) return [];

  const oldTokens = tokenize(oldText);
  const newTokens = tokenize(newText);
  const { oldIds, newIds } = assignTextIds(
    oldTokens.map((token) => token.text),
    newTokens.map((token) => token.text),
  );

  // Only the tokens between the shared start and the shared end go through Myers.
  const head = commonPrefixLen(oldIds, newIds);
  const tail = commonSuffixLen(oldIds.subarray(head), newIds.subarray(head));
  const ops = fn(
    oldIds.subarray(head, oldIds.length - tail),
    newIds.subarray(head, newIds.length - tail),
  );
  return buildHunks(ops, head, oldTokens, newTokens, oldText, newText);
}

// Each distinct token text maps to a single integer id shared across old/new so the core compares
// ids with `==` (equivalent to `oldTokens[x].text === newTokens[y].text`). The core returns a flat
// Int32Array of `[type, oldIdx, newIdx, ...]` triples where type is 0=equal, 1=insert, 2=delete
// (matching `DiffOp.type`); the unused index is -1.

const EQ = 0;
const INS = 1;
const DEL = 2;

/** Assign integer ids to texts, deduping identical text to the same id. */
function assignTextIds(
  oldTexts: readonly string[],
  newTexts: readonly string[],
): { oldIds: Int32Array; newIds: Int32Array } {
  const map = new Map<string, number>();
  let nextId = 0;
  const oldIds = new Int32Array(oldTexts.length);
  const newIds = new Int32Array(newTexts.length);

  for (const [texts, ids] of [
    [oldTexts, oldIds],
    [newTexts, newIds],
  ] as [readonly string[], Int32Array][]) {
    for (let i = 0; i < texts.length; i++) {
      const text = texts[i];
      let id = map.get(text);
      if (id === undefined) {
        id = nextId++;
        map.set(text, id);
      }
      ids[i] = id;
    }
  }
  return { oldIds, newIds };
}

export function jsMyers(a: Int32Array, b: Int32Array): Int32Array {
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

/**
 * The hunks of the runs of edits in `ops`, which start at token `head` of both texts. A token index
 * also gives a position in the text, since the tokens cover it without gaps.
 */
function buildHunks(
  ops: Int32Array,
  head: number,
  oldTokens: readonly Token[],
  newTokens: readonly Token[],
  oldText: string,
  newText: string,
): DiffHunk[] {
  const hunks: DiffHunk[] = [];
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
    const oldStart = oldTokens[oldFrom]?.offset ?? oldText.length;
    const oldEnd = oldTokens[oldIndex]?.offset ?? oldText.length;
    const newStart = newTokens[newFrom]?.offset ?? newText.length;
    const newEnd = newTokens[newIndex]?.offset ?? newText.length;
    hunks.push({
      type: oldStart === oldEnd ? "insert" : newStart === newEnd ? "delete" : "replace",
      oldStart,
      oldEnd,
      newStart,
      newEnd,
      oldText: oldText.slice(oldStart, oldEnd),
      newText: newText.slice(newStart, newEnd),
    });
  }
  return hunks;
}
