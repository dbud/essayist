import { TreeView } from "@lexical/react/LexicalTreeView";

import { activeEditor } from "#/signals/activeEditor.ts";

import Section from "./Section.tsx";

export default function LexicalTreeViewSection() {
  if (!activeEditor.value) return null;
  return (
    <Section title="Lexical Editor">
      <TreeView
        editor={activeEditor.value}
        viewClassName="font-mono p-1 text-[0.6rem] [&_pre]:whitespace-pre-wrap"
      />
    </Section>
  );
}
