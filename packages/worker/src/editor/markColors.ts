import type { Categories } from "#/models/categories.ts";
import type { MarkData } from "#/models/marks.data.ts";

export const FALLBACK_COLOR = "var(--color-ink)";

// The color of the category with the label of a mark; ink when no category has it.
export function colorForMark(mark: Pick<MarkData, "label">, categories: Categories): string {
  return categories.categoryOf(mark)?.color ?? FALLBACK_COLOR;
}
