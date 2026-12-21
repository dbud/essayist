import type { NodeKey } from "lexical";

import type { MeasuredBlock, SpanStart } from "#/models/layout.ts";

const SIDENOTE_GAP = 8;

/** A measured block with the marks whose top-most line is in it. */
export interface MarkedBlock extends MeasuredBlock {
  readonly marks: readonly MeasuredMark[]; // ordered
}

export interface Spacer {
  readonly before: number; // space above the block's text
  readonly after: number; // space below the block's text
}

export interface MeasuredMark {
  readonly id: string;
  readonly top: number;
}

export interface MeasuredMarks {
  readonly blocks: readonly MarkedBlock[]; // ordered
}

export interface MeasuredSidenote {
  readonly id: string;
  readonly height: number;
}

export interface MeasuredSidenotes {
  readonly sidenotes: readonly MeasuredSidenote[];
}

export interface Measured extends MeasuredMarks, MeasuredSidenotes {}

interface Mark {
  readonly id: string;
  top: number; // normalized, then laid out
}

interface Sidenote {
  readonly height: number; // measured
  top: number; // stacked top, assigned by layout
}

interface Block {
  readonly key: string;
  top: number; // measured, then normalized, then laid out
  readonly height: number;
  before: number; // spacer height: measured on input, computed by reflow
  after: number; // spacer height: measured on input, computed by reflow
  readonly marks: readonly Mark[];
}

/**
 * The blocks with their marks: each mark under the block of its start, ordered by top, then offset,
 * then id. Marks without a start are left out.
 */
export function pairMarks(
  blocks: readonly MeasuredBlock[],
  starts: ReadonlyMap<string, SpanStart>,
  marks: ReadonlyArray<{ readonly id: string; readonly offset: number }>,
): MeasuredMarks {
  const marksByBlock = new Map<NodeKey, { id: string; top: number; offset: number }[]>();
  for (const { id, offset } of marks) {
    const start = starts.get(id);
    if (start === undefined) continue;
    marksByBlock.getOrInsert(start.blockKey, []).push({ id, top: start.top, offset });
  }
  return {
    blocks: blocks.map((block) => ({
      ...block,
      marks: (marksByBlock.get(block.key) ?? [])
        .toSorted((a, b) => a.top - b.top || a.offset - b.offset || (a.id < b.id ? -1 : 1))
        .map(({ id, top }) => ({ id, top })),
    })),
  };
}

// parfit-ignore
// "aside": sidenotes are in a separate column, aligned with the lines of their marks.
// "stacked": sidenotes are in the text column, below the block that contains their mark.
export type SidenoteLayoutMode = "aside" | "stacked";

export class SidenoteLayout {
  readonly #blocks: readonly Block[];
  readonly #sidenotes: ReadonlyMap<string, Sidenote>;
  readonly #mode: SidenoteLayoutMode;

  constructor(measured: Measured, mode: SidenoteLayoutMode = "aside") {
    this.#mode = mode;
    this.#sidenotes = new Map<string, Sidenote>(
      measured.sidenotes.map(({ id, height }) => [id, { height, top: 0 }]),
    );
    // Mark records are copied because normalize mutates their tops.
    this.#blocks = measured.blocks.map((block) => ({
      ...block,
      marks: block.marks.map(({ id, top }) => ({ id, top })),
    }));
    this.#normalize();
    this.#reflow();
  }

  #normalize(): void {
    let offset = 0; // the spacer height of all blocks above
    for (const block of this.#blocks) {
      block.top -= offset;
      for (const mark of block.marks) mark.top -= offset + block.before;
      offset += block.before + block.after;
      block.before = 0;
      block.after = 0;
    }
  }

  #reflow(): void {
    let cursor = Number.NEGATIVE_INFINITY; // bottom of the last placed sidenote
    let offset = 0; // total spacer height above the current block
    let previous: Block | undefined = undefined;
    // Sets the sidenote top to `wanted`, or to the bottom of the previous sidenote plus the gap if
    // that is greater.
    const place = (mark: Mark, wanted: number) => {
      const sidenote = this.#sidenotes.get(mark.id);
      if (sidenote === undefined) return;
      sidenote.top = Math.max(wanted, cursor + SIDENOTE_GAP);
      cursor = sidenote.top + sidenote.height;
    };
    for (const block of this.#blocks) {
      if (this.#mode === "aside") {
        // Push the block down so that its first mark is at least SIDENOTE_GAP below the previous
        // sidenote. The push is the bottom spacer of the previous block, or the top spacer of the
        // first block. Sidenotes are aligned with their marks.
        const first = block.marks[0];
        const push =
          first === undefined ? 0 : Math.max(0, cursor + SIDENOTE_GAP - (first.top + offset));
        if (previous === undefined) block.before = push;
        else previous.after = push;
        offset += push;
        for (const mark of block.marks) place(mark, mark.top + offset);
      } else {
        // Sidenotes are placed below the block text. The bottom spacer of the block reserves their
        // height, which also shifts the unmeasured blocks below.
        const textBottom = block.top + offset + block.height;
        for (const mark of block.marks) place(mark, textBottom + SIDENOTE_GAP);
        block.after = Math.max(0, cursor - textBottom);
        offset += block.after;
      }
      previous = block;
    }
  }

  get margins(): ReadonlyMap<string, Spacer> {
    const margins = new Map<string, Spacer>();
    for (const { key, before, after } of this.#blocks) {
      if (before !== 0 || after !== 0) margins.set(key, { before, after });
    }
    return margins;
  }

  get sidenoteTops(): ReadonlyMap<string, number> {
    const sidenoteTops = new Map<string, number>();
    for (const { marks } of this.#blocks) {
      for (const { id } of marks) {
        const sidenote = this.#sidenotes.get(id);
        if (sidenote !== undefined) sidenoteTops.set(id, sidenote.top);
      }
    }
    return sidenoteTops;
  }
}
