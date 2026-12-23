import type { SpanFragmentRect } from "#/models/layout.ts";
import type { LineLabel } from "#/models/lines.ts";

import { BandRenderer } from "./highlights/BandRenderer.tsx";

const LINE_COLOR = "var(--color-accent)"; // same as `§N` in the sidenotes

interface LineHighlightsProps {
  rects: SpanFragmentRect[];
  labels: readonly LineLabel[];
  activeIds: ReadonlySet<string>;
}

/**
 * Bands behind the lines mentioned in the review comments, and `§N` labels at their starts. Only
 * the active ones are visible; the others stay in place at zero opacity, so they fade both in and
 * out.
 */
export function LineHighlights({ rects, labels, activeIds }: LineHighlightsProps) {
  if (rects.length === 0) return null;
  const colorById = new Map(rects.map(({ id }) => [id, LINE_COLOR]));
  return (
    <>
      <div class="line-highlights pointer-events-none absolute inset-0 z-mark">
        <BandRenderer rects={rects} colorById={colorById} activeIds={activeIds} innerId={null} />
      </div>
      {/* Above the text, unlike the bands. */}
      <div class="pointer-events-none absolute inset-0">
        {labels.map(({ id, number, left, top }) => (
          <span
            key={id}
            class={`line-label absolute${activeIds.has(id) ? " is-active" : ""}`}
            style={{ left, top }}
          >
            <span aria-hidden class="mark-badge-stroke">
              §{number}
            </span>
            <span class="relative">§{number}</span>
          </span>
        ))}
      </div>
    </>
  );
}
