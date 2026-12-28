import { useEditorModels } from "#/pages/editor/models.ts";

import NavigationDialog from "./NavigationDialog.tsx";

interface DeleteFileDialogProps {
  fileId: string | null;
  onClose: () => void;
  onDeleted?: () => void;
}

export default function DeleteFileDialog({ fileId, onClose, onDeleted }: DeleteFileDialogProps) {
  const tree = useEditorModels().fileTrees.current.value;
  return (
    <NavigationDialog
      open={fileId !== null}
      title={<>Delete &ldquo;{tree?.pathOf(fileId)}&rdquo;?</>}
      submit={{ label: "Delete", busy: "Deleting..." }}
      onSubmit={async () => {
        if (tree !== null && fileId !== null) await tree.remove(fileId);
      }}
      onClose={onClose}
      onDone={onDeleted}
    />
  );
}
