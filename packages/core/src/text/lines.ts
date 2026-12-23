import type { TextIndex } from "./indexed.ts";

/** The lines of a text, counted from 1. */
export class Lines {
  readonly #text: string;
  readonly #starts: readonly number[];

  private constructor(text: string, starts: readonly number[]) {
    this.#text = text;
    this.#starts = starts;
  }

  static scan(text: string): Lines {
    const starts = [0];
    let newline = text.indexOf("\n");
    while (newline !== -1) {
      starts.push(newline + 1);
      newline = text.indexOf("\n", newline + 1);
    }
    return new Lines(text, starts);
  }

  static join(text: string, parts: readonly Lines[]): Lines {
    const starts = [0];
    let offset = 0;
    for (const part of parts) {
      // The first line of a part continues the last line before it.
      for (let i = 1; i < part.#starts.length; i++) starts.push(offset + part.#starts[i]);
      offset += part.#text.length;
    }
    return new Lines(text, starts);
  }

  get count(): number {
    return this.#starts.length;
  }

  /** The offset of the start of `line`, clamped to the first and the last line. */
  start(line: number): number {
    return this.#starts[Math.min(Math.max(line, 1), this.count) - 1];
  }

  /** The line containing `offset`. */
  lineAt(offset: number): number {
    let low = 1;
    let high = this.#starts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.#starts[middle] <= offset) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** The text of `line` without its newline, or "" past the text. */
  text(line: number): string {
    if (line < 1 || line > this.count) return "";
    const end = line < this.count ? this.#starts[line] - 1 : this.#text.length;
    return this.#text.slice(this.#starts[line - 1], end);
  }

  /**
   * Each line after its number, right-aligned to six places. `range` keeps the lines `from` to
   * `to`, inclusive, clamped to the text.
   */
  numbered(range?: { readonly from: number; readonly to: number }): string {
    const from = Math.max(1, range?.from ?? 1);
    const to = Math.min(this.count, range?.to ?? this.count);
    const rows: string[] = [];
    for (let line = from; line <= to; line++) {
      rows.push(`${String(line).padStart(6)}: ${this.text(line)}`);
    }
    return rows.join("\n");
  }

  /**
   * The number of each line for the writer. Lines with text count from 1, and each blank line takes
   * the number before it with a letter: `"2a"` and `"2b"` for two blank lines after line 2.
   */
  displayNumbers(): ReadonlyMap<number, string> {
    const numbers = new Map<number, string>();
    let counted = 0;
    let blanks = 0;
    for (let line = 1; line <= this.count; line++) {
      if (this.text(line).trim() === "") {
        blanks++;
        numbers.set(line, `${counted}${letters(blanks)}`);
      } else {
        counted++;
        blanks = 0;
        numbers.set(line, String(counted));
      }
    }
    return numbers;
  }
}

Lines satisfies TextIndex<Lines>;

// Letters for `n`, counted from 1 like spreadsheet columns.
function letters(n: number): string {
  let result = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) {
    result = String.fromCharCode(97 + ((n - 1) % 26)) + result;
  }
  return result;
}
