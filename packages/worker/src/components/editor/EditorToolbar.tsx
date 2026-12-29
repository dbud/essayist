import {
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from "@lexical/list";
import { useModel, useSignal } from "@preact/signals";
import { FORMAT_TEXT_COMMAND } from "lexical";
import { Bold, Code, Italic, type LucideIcon, Strikethrough } from "lucide-preact";
import { useLayoutEffect } from "preact/hooks";

import BlockTypeSelect from "#/components/BlockTypeSelect.tsx";
import Melt from "#/components/ui/Melt.tsx";
import Tip from "#/components/ui/Tip.tsx";
import { $setBlocksType, type BlockType } from "#/editor/blockFormat.ts";
import { type ToolbarDisplay, ToolbarModel } from "#/models/toolbar.ts";
import { useEditorModels } from "#/pages/editor/models.ts";
import { activeEditor } from "#/signals/activeEditor.ts";

type FormatType = "bold" | "italic" | "strikethrough" | "code";

interface InlineButton {
  fmt: FormatType;
  label: string;
  tip: string;
  icon: LucideIcon;
}

const INLINE_BUTTONS: InlineButton[] = [
  { fmt: "bold", label: "Bold", tip: "Make it stand out at a glance.", icon: Bold },
  { fmt: "italic", label: "Emphasis", tip: "Stress it, as you would aloud.", icon: Italic },
  {
    fmt: "strikethrough",
    label: "Strikethrough",
    tip: "Cross it out but keep it on the page.",
    icon: Strikethrough,
  },
  { fmt: "code", label: "Code", tip: "Set it apart as code.", icon: Code },
];

const CARET_GAP_PX = 6;

interface EditorToolbarProps {
  disabled?: boolean;
}

export default function EditorToolbar({ disabled }: EditorToolbarProps) {
  const editor = activeEditor.value;
  const { selection } = useEditorModels();
  const toolbar = useModel(() => new ToolbarModel(selection));
  const current = toolbar.display.value;
  const held = useSignal<ToolbarDisplay | null>(null);
  useLayoutEffect(() => {
    if (current !== null) held.value = current;
  });
  const shown = current !== null && !disabled;
  const view = current ?? held.value;
  if (view === null) return null;
  const { mode, rect } = view;

  const format = (fmt: FormatType) => {
    if (!editor) return;
    editor.focus();
    editor.dispatchCommand(FORMAT_TEXT_COMMAND, fmt);
  };

  const setBlock = (type: BlockType) => {
    if (!editor) return;
    editor.focus();
    if (type === "bullet") {
      editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
      return;
    }
    if (type === "number") {
      editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
      return;
    }
    // Leaving a list for "normal": Lexical's list command unwraps the items.
    if (
      type === "normal" &&
      (selection.block.value === "bullet" || selection.block.value === "number")
    ) {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
      return;
    }
    editor.update(() => $setBlocksType(type));
  };

  const inlineDisabled = disabled || editor === null || selection.inCodeBlock.value;
  const left = rect.left;
  const top = rect.above ? rect.top - CARET_GAP_PX : rect.top + rect.height + CARET_GAP_PX;

  return (
    <div
      class={`floating-toolbar absolute z-panel${shown ? " is-open" : ""}`}
      onMouseDown={(e) => e.preventDefault()}
      style={{ left, top }}
    >
      <div class={`flex items-center gap-2${rect.above ? " -translate-y-full" : ""}`}>
        <BlockTypeSelect block={selection.block.value} onChange={setBlock} disabled={disabled} />
        {mode === "selection" &&
          INLINE_BUTTONS.map(({ fmt, label, tip, icon: Icon }) => (
            <Melt key={fmt} class="-translate-y-px">
              <button
                type="button"
                class={`btn btn--small ${selection[fmt].value ? "btn--accent" : "btn--solid"}`}
                disabled={inlineDisabled}
                aria-label={label}
                aria-pressed={selection[fmt].value}
                onClick={() => format(fmt)}
              >
                <Icon />
                <Tip up={rect.above}>{tip}</Tip>
              </button>
            </Melt>
          ))}
      </div>
    </div>
  );
}
