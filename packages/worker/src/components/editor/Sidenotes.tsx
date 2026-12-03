import { useElementHeights } from "#/hooks/useElementHeights.ts";
import type { ScrollContainerRef } from "#/hooks/useScrollViewport.ts";
import { usePreferences } from "#/models/preferences.ts";
import type { SidenoteView } from "#/models/sidenotes.ts";
import { useEditorModels } from "#/pages/editor/models.ts";
import { activeEditor } from "#/signals/activeEditor.ts";

import GhostSidenote from "./GhostSidenote.tsx";
import Sidenote from "./Sidenote.tsx";

const clamp = (x: number) => Math.min(1, Math.max(0, x));

interface SidenotesProps {
  scrollContainerRef: ScrollContainerRef;
}

export default function Sidenotes({ scrollContainerRef }: SidenotesProps) {
  const { sidenotes } = useEditorModels();
  const { viewerFont } = usePreferences();
  const editor = activeEditor.value;
  const { scrollTop, viewportHeight } = sidenotes;
  const stacked = sidenotes.layoutMode.value === "stacked";
  const { heights, entries, views, topGhost, bottomGhost } = sidenotes.current.value;
  // Measure rendered sidenote heights for stacking. Re-measure when the entries or the font change
  // and on marks-column width changes. `entries` is independent of `heights`, so this can't cycle
  // with its own output. Sidenotes stay visibility:hidden until measured so the unstacked first
  // paint never shows overlap. Ghosts omit data-mark-id so they aren't measured.
  const innerRef = useElementHeights<HTMLDivElement>(heights, {
    selector: "[data-mark-id]",
    key: "markId",
    deps: [entries.value, viewerFont.value],
  });

  // Sidenotes stay invisible until measured. In aside mode they are also invisible whenever they
  // extend past a viewport edge, where the pinned ghost takes over. At exact edge alignment the
  // regular sidenote wins: visible, with no ghost -- so a ghost click lands on the solid note.
  const isHidden = (v: SidenoteView) =>
    !heights.value.has(v.entry.mark.id) ||
    (!stacked &&
      viewportHeight.value > 0 &&
      (v.top < scrollTop.value || v.top + v.height > scrollTop.value + viewportHeight.value));

  // Ghost boxes in content coordinates; absent ghosts fall outside the panel derivation via
  // infinities.
  const topGhostHeight = topGhost.value
    ? (heights.value.get(topGhost.value.entry.mark.id) ?? 0)
    : 0;
  const bottomGhostHeight = bottomGhost.value
    ? (heights.value.get(bottomGhost.value.entry.mark.id) ?? 0)
    : 0;
  const topGhostBottom = topGhost.value
    ? scrollTop.value + topGhostHeight
    : Number.NEGATIVE_INFINITY;
  const bottomGhostTop = bottomGhost.value
    ? scrollTop.value + viewportHeight.value - bottomGhostHeight
    : Number.POSITIVE_INFINITY;

  // Paper panel behind the fully-visible sidenotes: it spans from the first visible note (or the
  // head of the bottom ghost, when it pokes above) to the last visible note (or the tail of the top
  // ghost, when it hangs below), and occludes the ghost parts in between. The edge-anchored parts
  // of the ghosts outside the panel stay visible.
  const visible = views.value.filter((v) => !isHidden(v));
  const first = visible.at(0);
  const last = visible.at(-1);
  const panelTop = Math.min(first ? first.top : Number.POSITIVE_INFINITY, bottomGhostTop);
  const panelBottom = Math.max(
    last ? last.top + last.height : Number.NEGATIVE_INFINITY,
    topGhostBottom,
  );
  const hasPanel = !stacked && panelTop < panelBottom;

  // The panel casts a shadow onto a ghost only while its edge sits inside the box of that ghost
  // (partial coverage).
  const coversTopGhost = hasPanel && panelTop < topGhostBottom;
  const coversBottomGhost = hasPanel && panelBottom > bottomGhostTop;

  // Partial occlusion of each ghost (0..1): drives the fade of the ghost and the panel shadow
  // intensity.
  const topOcclusion =
    topGhost.value && hasPanel ? clamp((topGhostBottom - panelTop) / topGhostHeight) : 0;
  const bottomOcclusion =
    bottomGhost.value && hasPanel ? clamp((panelBottom - bottomGhostTop) / bottomGhostHeight) : 0;

  return (
    <div class="relative h-full" ref={innerRef} style={{ "--vp-h": `${viewportHeight.value}px` }}>
      {/* Ghost slots render first, so real sidenotes paint over them. */}
      {bottomGhost.value && (
        <GhostSidenote
          key={bottomGhost.value.key}
          view={bottomGhost.value}
          editor={editor}
          scrollContainerRef={scrollContainerRef}
          occlusion={bottomOcclusion}
          color={bottomGhost.value.entry.color}
        />
      )}
      {topGhost.value && (
        <GhostSidenote
          key={topGhost.value.key}
          view={topGhost.value}
          editor={editor}
          scrollContainerRef={scrollContainerRef}
          occlusion={topOcclusion}
          color={topGhost.value.entry.color}
        />
      )}
      {hasPanel && (
        <div
          class={`sidenote-panel${coversTopGhost ? " is-covered-top" : ""}${
            coversBottomGhost ? " is-covered-bottom" : ""
          }`}
          style={{
            top: panelTop,
            height: panelBottom - panelTop,
            "--occlusion-top": String(topOcclusion),
            "--occlusion-bottom": String(bottomOcclusion),
          }}
        />
      )}
      {views.value.map((v) => (
        <Sidenote key={v.key} view={v} editor={editor} hidden={isHidden(v)} color={v.entry.color} />
      ))}
    </div>
  );
}
