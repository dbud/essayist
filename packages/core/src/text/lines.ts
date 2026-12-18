/** The lines of a text, counted from 1. */
export class Lines {
  readonly #text: string;
  readonly #starts: readonly number[];

  constructor(text: string) {
    this.#text = text;
    const starts = [0];
    let newline = text.indexOf("\n");
    while (newline !== -1) {
      starts.push(newline + 1);
      newline = text.indexOf("\n", newline + 1);
    }
    this.#starts = starts;
  }

  get count(): number {
    return this.#starts.length;
  }

  /** The offset of the start of `line`, clamped to the first and the last line. */
  start(line: number): number {
    return this.#starts[Math.min(Math.max(line, 1), this.count) - 1];
  }

  /** The line that `offset` falls on. */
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
}
