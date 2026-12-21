import type { TargetedMouseEvent } from "preact";

/** Whether `click` ended a selection of text inside its element. Never true for a key press. */
export function endsTextSelection(click: TargetedMouseEvent<Element>): boolean {
  const selection = document.getSelection();
  return (
    click.detail > 0 && // 0 for a click made by a key
    selection !== null &&
    !selection.isCollapsed &&
    click.currentTarget.contains(selection.anchorNode)
  );
}
