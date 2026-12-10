/** Each line of `text` after its number, right-aligned to six places. `range` keeps the lines
 * `from` to `to`, counted from 1 and inclusive, clamped to the text. */
export function numberLines(
  text: string,
  range?: { readonly from: number; readonly to: number },
): string {
  const lines = text.split("\n");
  const from = Math.max(1, range?.from ?? 1);
  const to = Math.min(lines.length, range?.to ?? lines.length);
  return lines
    .slice(from - 1, to)
    .map((line, index) => `${String(from + index).padStart(6)}: ${line}`)
    .join("\n");
}

/** The offset of the start of `line`, counted from 1. A line past the end gives the offset of the
 * last line. */
export function lineToOffset(text: string, line: number): number {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const newline = text.indexOf("\n", offset);
    if (newline === -1) break;
    offset = newline + 1;
  }
  return offset;
}

/** The line that `offset` falls on, counted from 1. */
export function offsetToLine(text: string, offset: number): number {
  return text.slice(0, offset).split("\n").length;
}
