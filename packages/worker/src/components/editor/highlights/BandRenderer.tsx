import { FALLBACK_COLOR } from "#/editor/markColors.ts";
import type { SpanFragmentRect } from "#/models/layout.ts";

import type { HighlightRendererProps } from "./types.ts";

// Translucent colored band behind each marked line segment, stacked per overlapping mark. Active id
// gets a higher opacity (.mark-band / .is-active).
export function BandRenderer({ rects, colorById, activeIds, innerId }: HighlightRendererProps) {
  // Keyed by span, so a band that fades never moves to another span.
  const rectsById = Map.groupBy(rects, ({ id }) => id);
  return (
    <>
      {Array.from(rectsById, ([id, spanRects]) => (
        <SpanBands
          key={id}
          rects={spanRects}
          state={id === innerId ? "is-inner" : activeIds.has(id) ? "is-active" : ""}
          color={colorById.get(id) ?? FALLBACK_COLOR}
        />
      ))}
    </>
  );
}

interface SpanBandsProps {
  rects: SpanFragmentRect[];
  state: "is-inner" | "is-active" | "";
  color: string;
}

function SpanBands({ rects, state, color }: SpanBandsProps) {
  return (
    <>
      {rects.map(({ left, top, width, height, order, bandCount }, i) => {
        const bandHeight = height / bandCount;
        return (
          <div
            key={i}
            class={`mark-band ${state}`}
            style={{
              left,
              top: top + order * bandHeight,
              width,
              height: bandHeight,
              backgroundColor: color,
              color,
            }}
          />
        );
      })}
    </>
  );
}
