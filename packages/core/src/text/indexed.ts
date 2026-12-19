import { DiffTokens } from "./diff.ts";
import { Lines } from "./lines.ts";
import { Words } from "./words.ts";

export interface TextIndex<T> {
  scan(text: string): T;
  /** `parts` index consecutive pieces of `text`. */
  join(text: string, parts: readonly T[]): T;
}

/** A text with its indexes, each built on first use. */
export class IndexedText {
  readonly text: string;
  #parts: readonly IndexedText[] | undefined;
  #lines: Lines | undefined;
  #words: Words | undefined;
  #diffTokens: DiffTokens | undefined;
  #vocabulary: Map<string, number> | undefined;
  #diffIds: WeakMap<IndexedText, Int32Array> | undefined;

  constructor(text: string) {
    this.text = text;
  }

  /**
   * Joins the texts of `parts`. Each index of the result copies the indexes of the parts instead of
   * scanning the joined text.
   */
  static join(parts: readonly IndexedText[]): IndexedText {
    const joined = new IndexedText(parts.map((part) => part.text).join(""));
    joined.#parts = parts;
    return joined;
  }

  get lines(): Lines {
    return (this.#lines ??= this.#index(Lines, (part) => part.lines));
  }

  get words(): Words {
    return (this.#words ??= this.#index(Words, (part) => part.words));
  }

  get diffTokens(): DiffTokens {
    return (this.#diffTokens ??= this.#index(DiffTokens, (part) => part.diffTokens));
  }

  #index<T>(index: TextIndex<T>, of: (part: IndexedText) => T): T {
    return this.#parts ? index.join(this.text, this.#parts.map(of)) : index.scan(this.text);
  }

  /**
   * The ids of the diff tokens of `text`, from the vocabulary of this text: a token has the same id
   * in every text diffed against this one.
   */
  diffIdsOf(text: IndexedText): Int32Array {
    const vocabulary = (this.#vocabulary ??= new Map());
    return (this.#diffIds ??= new WeakMap()).getOrInsertComputed(text, ({ diffTokens: tokens }) => {
      const ids = new Int32Array(tokens.count);
      for (let i = 0; i < tokens.count; i++) {
        ids[i] = vocabulary.getOrInsert(tokens.text(i), vocabulary.size);
      }
      return ids;
    });
  }

  /**
   * The offset of the copy of `pattern` nearest to `near`, the earlier one on a tie, or null when
   * no copy fits in `[near - withinChars, near + withinChars)`. Taking the nearest copy keeps marks
   * on repeated text from moving to another copy.
   */
  findExactNear(pattern: string, near: number, withinChars: number = Infinity): number | null {
    const start = Math.max(0, near - withinChars);
    const end = Math.min(this.text.length, near + withinChars);
    if (end - start < pattern.length) return null;
    const window = this.text.slice(start, end);
    const at = near - start;
    const before = window.lastIndexOf(pattern, at);
    const after = window.indexOf(pattern, at + 1);
    if (after === -1) return before === -1 ? null : start + before;
    if (before === -1) return start + after;
    return start + (at - before <= after - at ? before : after);
  }

  /**
   * Like `findExactNear`, with the radius reaching the farther edge of the `withinTokens` words on
   * each side of the word nearest `near`.
   */
  findExactInTokenWindow(
    pattern: string,
    { near, withinTokens }: { near: number; withinTokens: number },
  ): number | null {
    const [start, end] = this.words.windowAround(near, withinTokens);
    return this.findExactNear(pattern, near, Math.max(near - start, end - near));
  }
}
