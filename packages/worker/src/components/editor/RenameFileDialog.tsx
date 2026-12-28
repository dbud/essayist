import { useSignal } from "@preact/signals";

import { useEditorModels } from "#/pages/editor/models.ts";

import NavigationDialog from "./NavigationDialog.tsx";

interface RenameFileDialogProps {
  fileId: string | null;
  onClose: () => void;
  onRenamed?: () => void;
}

export default function RenameFileDialog({ fileId, onClose, onRenamed }: RenameFileDialogProps) {
  const tree = useEditorModels().fileTrees.current.value;
  const current = tree?.pathOf(fileId) ?? null;
  // null until the path is edited, so the input starts from the current path
  const edited = useSignal<string | null>(null);
  const path = (edited.value ?? current ?? "").trim();

  return (
    <NavigationDialog
      open={current !== null}
      title={<>Rename &ldquo;{current}&rdquo;</>}
      submit={{ label: "Rename", busy: "Renaming...", disabled: path === "" }}
      onSubmit={async () => {
        if (tree !== null && fileId !== null && path !== current) await tree.rename(fileId, path);
      }}
      onClose={() => {
        edited.value = null;
        onClose();
      }}
      onDone={onRenamed}
    >
      <label class="sr-only" for="rename-file-path">
        Path
      </label>
      <input
        id="rename-file-path"
        type="text"
        autocomplete="off"
        value={edited.value ?? current ?? ""}
        onInput={(e) => (edited.value = e.currentTarget.value)}
      />
    </NavigationDialog>
  );
}
