import type { SpanFragmentRect } from "#/models/layout.ts";

import { BandRenderer } from "./highlights/BandRenderer.tsx";

const LINE_COLOR = "var(--color-accent)"; // same as `§N` in the sidenotes
const NO_IDS: ReadonlySet<string> = new Set();

/** Bands behind the lines mentioned in the review comments. */
export function LineHighlights({ rects }: { rects: SpanFragmentRect[] }) {
  if (rects.length === 0) return null;
  const colorById = new Map(rects.map(({ id }) => [id, LINE_COLOR]));
  return (
    <div class="line-highlights pointer-events-none absolute inset-0 z-mark">
      <BandRenderer rects={rects} colorById={colorById} activeIds={NO_IDS} innerId={null} />
    </div>
  );
}
