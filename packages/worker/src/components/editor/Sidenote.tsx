import type { LexicalEditor } from "lexical";

import { SELECT_MARK_COMMAND } from "#/editor/markExtension.ts";
import type { SidenoteView } from "#/models/sidenotes.ts";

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
    <button
      type="button"
      data-mark-id={mark.id}
      class={`sidenote ${active ? "is-active" : ""} ${hidden ? "invisible" : ""}`}
      style={{ "--mark-color": color, top }}
      title="Jump to mark in editor"
      onClick={() => editor?.dispatchCommand(SELECT_MARK_COMMAND, mark.id)}
    >
      <div class="flex items-start gap-2">
        <span class="sidenote-ordinal">{ordinal}</span>
        <div class="min-w-0 flex flex-col gap-1">
          <div class="text-ink">
            <span class="badge">{mark.label}</span>
            <span class="min-w-0 flex-1">
              <MarkComment comment={mark.comment} />
            </span>
          </div>
          {mark.status === "stale" && mark.selectedText && (
            <div class="font-serif italic text-ink line-clamp-2 line-through">
              &ldquo;{mark.selectedText}&rdquo;
            </div>
          )}
        </div>
      </div>
    </button>
  );
}
