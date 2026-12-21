import type { LexicalEditor } from "lexical";

import { SELECT_SPAN_COMMAND } from "#/editor/spanExtension.ts";
import type { SidenoteView } from "#/models/sidenotes.ts";
import { endsTextSelection } from "#/utils/selection.ts";

import { MarkComment } from "./MarkComment.tsx";

interface SidenoteProps {
  view: SidenoteView;
  editor: LexicalEditor | null;
  hidden: boolean;
  color: string;
}

export default function Sidenote({ view, editor, hidden, color }: SidenoteProps) {
  const { entry, top } = view;
  const { mark, ordinal, active } = entry;
  return (
    <div
      data-mark-id={mark.id}
      class={`sidenote ${active ? "is-active" : ""} ${hidden ? "invisible" : ""}`}
      style={{ "--mark-color": color, top }}
      title="Jump to mark in editor"
      onClick={(event) => {
        if (endsTextSelection(event)) return;
        editor?.dispatchCommand(SELECT_SPAN_COMMAND, mark.id);
      }}
    >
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
          {mark.status === "lost" && mark.selectedText && (
            <div class="font-serif italic text-ink line-clamp-2 line-through">
              &ldquo;{mark.selectedText}&rdquo;
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
