import { SELECT_SPAN_COMMAND } from "#/editor/spanExtension.ts";
import { lineSpanId } from "#/models/lines.ts";
import { useEditorModels } from "#/pages/editor/models.ts";
import { activeEditor } from "#/signals/activeEditor.ts";

/** `§N`: jumps to the line in the editor, or plain text when the line has no text there. */
export function LineMention({ line }: { line: number }) {
  const { lines } = useEditorModels();
  const id = lineSpanId(line);
  const length = lines.spans.value.get(id)?.length ?? 0;
  if (length === 0) return <>§{line}</>;
  return (
    <button
      type="button"
      class="cursor-pointer text-accent underline"
      title={`Jump to line ${line}`}
      onClick={(event) => {
        // Otherwise the card would jump to its mark too.
        event.stopPropagation();
        activeEditor.value?.dispatchCommand(SELECT_SPAN_COMMAND, id);
      }}
    >
      §{line}
    </button>
  );
}
