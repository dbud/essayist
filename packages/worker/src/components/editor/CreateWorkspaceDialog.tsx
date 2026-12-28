import { useSignal } from "@preact/signals";

import { useEditorModels } from "#/pages/editor/models.ts";

import NavigationDialog from "./NavigationDialog.tsx";

interface CreateWorkspaceDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

export default function CreateWorkspaceDialog({
  open,
  onClose,
  onCreated,
}: CreateWorkspaceDialogProps) {
  const { workspaces } = useEditorModels();
  const name = useSignal("");
  const trimmed = name.value.trim();

  return (
    <NavigationDialog
      open={open}
      title="New project"
      submit={{ label: "Create", busy: "Creating...", disabled: trimmed === "" }}
      onSubmit={async () => {
        await workspaces.create(trimmed);
        name.value = "";
      }}
      onClose={onClose}
      onDone={onCreated}
    >
      <label class="sr-only" for="create-project-name">
        Name
      </label>
      <input
        id="create-project-name"
        type="text"
        placeholder="Project name"
        value={name.value}
        onInput={(e) => (name.value = e.currentTarget.value)}
      />
    </NavigationDialog>
  );
}
