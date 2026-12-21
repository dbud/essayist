import type { LexicalEditor } from "lexical";
import { MoveDown, MoveUp } from "lucide-preact";

import { scrollGapTop } from "#/editor/domMeasure.ts";
import { SELECT_SPAN_COMMAND } from "#/editor/spanExtension.ts";
import { useMediaQuery } from "#/hooks/useMediaQuery.ts";
import type { ScrollContainerRef } from "#/hooks/useScrollViewport.ts";
import type { GhostSidenoteView } from "#/models/sidenotes.ts";
import { endsTextSelection } from "#/utils/selection.ts";

import { MarkComment } from "./MarkComment.tsx";

interface GhostSidenoteProps {
  view: GhostSidenoteView;
  editor: LexicalEditor | null;
  scrollContainerRef: ScrollContainerRef;
  occlusion: number;
  color: string;
}

export default function GhostSidenote({
  view,
  editor,
  scrollContainerRef,
  occlusion,
  color,
}: GhostSidenoteProps) {
  const { entry, ghost, trueTop } = view;
  const { mark, ordinal } = entry;
  const Icon = ghost === "bottom" ? MoveDown : MoveUp;
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  return (
    // Full-height slot with a flow origin at the column top so the sticky card is always in the
    // stuck state. The slot never intercepts clicks.
    <div class="ghost-slot">
      <div
        class={`sidenote is-ghost ${entry.active ? "is-active" : ""}${
          ghost === "bottom" ? " ghost-bottom" : ""
        }`}
        style={{
          "--mark-color": color,
          "--ghost-opacity": String(1 - 0.9 * Math.sqrt(occlusion)),
        }}
        title="Offscreen; jump to mark"
        onClick={(event) => {
          if (endsTextSelection(event)) return;
          editor?.dispatchCommand(SELECT_SPAN_COMMAND, mark.id);
          // The scroll-into-view of the selection fires inside the dispatch; defer ours by a frame
          // so the jump target is the final position.
          requestAnimationFrame(() => {
            const scroller = scrollContainerRef.current;
            if (scroller === null) return;
            scroller.scrollTo({
              top: trueTop + scrollGapTop(scroller),
              behavior: reducedMotion.value ? "instant" : "smooth",
            });
          });
        }}
      >
        <Icon size={16} class="ghost-arrow" />
        <div class="flex items-start gap-2">
          {/* Its clicks bubble up to the card. */}
          <button type="button" class="sidenote-ordinal" aria-label={`Jump to mark ${ordinal}`}>
            {ordinal}
          </button>
          <div class="min-w-0 flex flex-col gap-1">
            <div class="text-ink">
              <span class="badge">{mark.label}</span>
              <span class="min-w-0 flex-1">
                <MarkComment comment={mark.comment} />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
