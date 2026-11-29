import NavigationDialog from "#/components/editor/NavigationDialog.tsx";
import { useEditorModels } from "#/pages/editor/models.ts";

interface RemoveFileDialogProps {
  fileId: string | null;
  onClose: () => void;
  onRemoved?: () => void;
}

export default function RemoveFileDialog({ fileId, onClose, onRemoved }: RemoveFileDialogProps) {
  const tree = useEditorModels().fileTrees.current.value;
  return (
    <NavigationDialog
      open={fileId !== null}
      title={<>Remove &ldquo;{tree?.pathOf(fileId)}&rdquo;?</>}
      submit={{ label: "Remove", busy: "Removing..." }}
      onSubmit={async () => {
        if (tree !== null && fileId !== null) await tree.remove(fileId);
      }}
      onClose={onClose}
      onDone={onRemoved}
    />
  );
}
