import { Lines } from "./lines.ts";
import { Words } from "./words.ts";

/** A text with its indexes, each built on first use. */
export class IndexedText {
  readonly text: string;
  #lines: Lines | undefined;
  #words: Words | undefined;

  constructor(text: string) {
    this.text = text;
  }

  get lines(): Lines {
    return (this.#lines ??= new Lines(this.text));
  }

  get words(): Words {
    return (this.#words ??= new Words(this.text));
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
