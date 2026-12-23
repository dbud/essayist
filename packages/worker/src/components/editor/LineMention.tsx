import { useEffect } from "preact/hooks";

import { SELECT_SPAN_COMMAND } from "#/editor/spanExtension.ts";
import { lineSpanId } from "#/models/lines.ts";
import { useEditorModels } from "#/pages/editor/models.ts";
import { activeEditor } from "#/signals/activeEditor.ts";

/**
 * `§N`: highlights the line while hovered or focused, and jumps to it on click. Plain text when the
 * line has no text in the editor.
 */
export function LineMention({ line }: { line: number }) {
  const { spans, numbers, hoveredId, clickedId } = useEditorModels().lines;
  const id = lineSpanId(line);
  // A line past the end of the text keeps the number from the comment.
  const number = numbers.value.get(line) ?? String(line);
  const enter = () => {
    hoveredId.value = id;
  };
  const leave = () => {
    if (hoveredId.value === id) hoveredId.value = null;
  };
  // A mention removed from under the pointer gets no leave event.
  useEffect(() => leave, [id]);

  const length = spans.value.get(id)?.length ?? 0;
  if (length === 0) return <>§{number}</>;
  return (
    <button
      type="button"
      class="cursor-pointer text-accent underline"
      title={`Jump to section ${number}`}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={enter}
      onBlur={leave}
      onClick={(event) => {
        // Otherwise the card would jump to its mark too.
        event.stopPropagation();
        clickedId.value = id;
        activeEditor.value?.dispatchCommand(SELECT_SPAN_COMMAND, id);
      }}
    >
      §{number}
    </button>
  );
}
