import NavigationDialog from "#/components/editor/NavigationDialog.tsx";
import { useEditorModels } from "#/pages/editor/models.ts";

interface DeleteWorkspaceDialogProps {
  open: boolean;
  onClose: () => void;
  onDeleted?: () => void;
}

export default function DeleteWorkspaceDialog({
  open,
  onClose,
  onDeleted,
}: DeleteWorkspaceDialogProps) {
  const { workspaces } = useEditorModels();
  const workspace = workspaces.current.value;

  return (
    <NavigationDialog
      open={open}
      title={<>Delete project &ldquo;{workspace?.name}&rdquo;?</>}
      submit={{ label: "Delete", busy: "Deleting...", disabled: workspace === undefined }}
      onSubmit={async () => {
        if (workspace !== undefined) await workspaces.remove(workspace.id);
      }}
      onClose={onClose}
      onDone={onDeleted}
    />
  );
}
