import { useElementHeights } from "#/hooks/useElementHeights.ts";
import type { ScrollContainerRef } from "#/hooks/useScrollViewport.ts";
import { usePreferences } from "#/models/preferences.ts";
import { useEditorModels } from "#/pages/editor/models.ts";

import GhostSidenote from "./GhostSidenote.tsx";
import Sidenote from "./Sidenote.tsx";

interface SidenotesProps {
  scrollContainerRef: ScrollContainerRef;
}

export default function Sidenotes({ scrollContainerRef }: SidenotesProps) {
  const { sidenotes } = useEditorModels();
  const { viewerFont } = usePreferences();
  const { viewportHeight, heights, entries, views, topGhost, bottomGhost, panel, bottom } =
    sidenotes;
  // Measure rendered sidenote heights for stacking. Re-measure when the entries or the font change
  // and on marks-column width changes. `entries` is independent of `heights`, so this can't cycle
  // with its own output. Sidenotes stay visibility:hidden until measured so the unstacked first
  // paint never shows overlap. Ghosts omit data-mark-id so they aren't measured.
  const innerRef = useElementHeights<HTMLDivElement>(heights, {
    selector: "[data-mark-id]",
    key: "markId",
    deps: [entries.value, viewerFont.value],
  });

  const topOcclusion = topGhost.value?.occlusion ?? 0;
  const bottomOcclusion = bottomGhost.value?.occlusion ?? 0;

  return (
    <div
      class="relative h-full"
      ref={innerRef}
      style={{
        "--vp-h": `${viewportHeight.value}px`,
        minHeight: `calc(${bottom.value}px + var(--content-pad-bottom))`,
      }}
    >
      {/* Ghost slots render first, so real sidenotes paint over them. */}
      {bottomGhost.value && (
        <GhostSidenote
          key={bottomGhost.value.key}
          view={bottomGhost.value}
          scrollContainerRef={scrollContainerRef}
          color={bottomGhost.value.entry.color}
        />
      )}
      {topGhost.value && (
        <GhostSidenote
          key={topGhost.value.key}
          view={topGhost.value}
          scrollContainerRef={scrollContainerRef}
          color={topGhost.value.entry.color}
        />
      )}
      {/* The panel casts a shadow onto overlapping ghosts. */}
      {panel.value && (
        <div
          class={`sidenote-panel${topOcclusion > 0 ? " is-covered-top" : ""}${
            bottomOcclusion > 0 ? " is-covered-bottom" : ""
          }`}
          style={{
            top: panel.value.top,
            height: panel.value.bottom - panel.value.top,
            "--occlusion-top": String(topOcclusion),
            "--occlusion-bottom": String(bottomOcclusion),
          }}
        />
      )}
      {views.value.map((v) => (
        <Sidenote key={v.key} view={v} color={v.entry.color} />
      ))}
    </div>
  );
}
