import type { SpanFragmentRect } from "#/models/layout.ts";

import { BandRenderer } from "./highlights/BandRenderer.tsx";

const LINE_COLOR = "var(--color-accent)"; // same as `§N` in the sidenotes

interface LineHighlightsProps {
  rects: SpanFragmentRect[];
  activeIds: ReadonlySet<string>;
}

/**
 * Bands behind the lines mentioned in the review comments. Only the active ones are visible; the
 * others stay in place at zero opacity, so a band fades both in and out.
 */
export function LineHighlights({ rects, activeIds }: LineHighlightsProps) {
  if (rects.length === 0) return null;
  const colorById = new Map(rects.map(({ id }) => [id, LINE_COLOR]));
  return (
    <div class="line-highlights pointer-events-none absolute inset-0 z-mark">
      <BandRenderer rects={rects} colorById={colorById} activeIds={activeIds} innerId={null} />
    </div>
  );
}
