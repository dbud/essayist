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
