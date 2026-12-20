import type { IndexedText } from "@essayist/core";
import { CodeExtension } from "@lexical/code";
import { AutoFocusExtension, HorizontalRuleExtension } from "@lexical/extension";
import { HistoryExtension } from "@lexical/history";
import { LinkExtension } from "@lexical/link";
import { ListExtension } from "@lexical/list";
import { MarkExtension } from "@lexical/mark";
import { RichTextExtension } from "@lexical/rich-text";
import type { ReadonlySignal, Signal } from "@preact/signals";
import { configExtension, defineExtension, type NodeKey } from "lexical";

import type { MeasuredMarks, Spacer } from "#/geometry/layout.ts";
import type { EditorSelection } from "#/models/editorSelection.ts";
import type { MarkFragmentBadge, SpanFragmentRect, MarkOrdinals } from "#/models/sidenotes.ts";
import type { Mark } from "#/models/spans.ts";

import { ApplyBlockMarginExtension } from "./applyBlockMarginExtension.ts";
import { CaretExtension } from "./caretExtension.ts";
import { MarksAtCursorExtension } from "./marksAtCursorExtension.ts";
import { PartialUpdateExtension } from "./partialUpdateExtension.ts";
import { PastePolicyExtension } from "./paste/pastePolicyExtension.ts";
import { SidenoteExtension } from "./sidenoteExtension.ts";
import { SpansExtension } from "./spanExtension.ts";
import { ToolbarStateExtension } from "./toolbarStateExtension.ts";

interface EditorDeps {
  marks: ReadonlySignal<readonly Mark[]>;
  markdown: ReadonlySignal<IndexedText>;
  selection: EditorSelection;
  measuredMarks: Signal<MeasuredMarks>;
  margins: ReadonlySignal<ReadonlyMap<NodeKey, Spacer>>;
  markOrdinals: ReadonlySignal<MarkOrdinals>;
  markFragmentBadges: Signal<MarkFragmentBadge[]>;
  spanFragmentRects: Signal<SpanFragmentRect[]>;
  fonts: ReadonlyArray<Signal<string>>;
  writable: boolean;
}

export function createEditorExtension(
  fileId: string,
  {
    marks,
    markdown,
    selection,
    measuredMarks,
    margins,
    markOrdinals,
    markFragmentBadges,
    spanFragmentRects,
    fonts,
    writable,
  }: EditorDeps,
) {
  return defineExtension({
    name: "[root]",
    namespace: "essayist-editor",
    editable: writable,
    theme: {
      text: {
        italic: "italic",
        strikethrough: "line-through",
        underline: "underline",
      },
    },
    dependencies: [
      RichTextExtension,
      HistoryExtension,
      configExtension(AutoFocusExtension, { defaultSelection: "rootStart" }),
      LinkExtension,
      ListExtension,
      CodeExtension,
      HorizontalRuleExtension,
      PastePolicyExtension,
      configExtension(SpansExtension, {
        fileId,
        marks,
        markdown,
      }),
      configExtension(SidenoteExtension, {
        measuredMarks,
        markOrdinals,
        markFragmentBadges,
        spanFragmentRects,
        marks,
        fonts,
      }),
      configExtension(ApplyBlockMarginExtension, { margins }),
      configExtension(ToolbarStateExtension, { selection }),
      configExtension(MarksAtCursorExtension, { selection }),
      configExtension(CaretExtension, { selection }),
      PartialUpdateExtension,
    ],
  });
}

export const bootstrapEditorExtension = defineExtension({
  name: "[bootstrap]",
  namespace: "bootstrap-markdown",
  dependencies: [
    RichTextExtension,
    LinkExtension,
    ListExtension,
    CodeExtension,
    HorizontalRuleExtension,
    MarkExtension,
  ],
});
