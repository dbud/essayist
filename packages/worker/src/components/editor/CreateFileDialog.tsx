import { useSignal } from "@preact/signals";

import NavigationDialog from "#/components/editor/NavigationDialog.tsx";
import { useEditorModels } from "#/pages/editor/models.ts";

interface CreateFileDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

export default function CreateFileDialog({ open, onClose, onCreated }: CreateFileDialogProps) {
  const { fileTrees } = useEditorModels();
  const name = useSignal("");
  const trimmed = name.value.trim();

  return (
    <NavigationDialog
      open={open}
      title="New file"
      submit={{ label: "Create", busy: "Creating...", disabled: trimmed === "" }}
      onSubmit={() => {
        fileTrees.current.value?.startPending(trimmed);
        name.value = "";
      }}
      onClose={onClose}
      onDone={onCreated}
    >
      <label for="create-file-name">Name</label>
      <input
        id="create-file-name"
        type="text"
        placeholder="e.g. Essay draft"
        autocomplete="off"
        value={name.value}
        onInput={(e) => (name.value = e.currentTarget.value)}
      />
    </NavigationDialog>
  );
}
