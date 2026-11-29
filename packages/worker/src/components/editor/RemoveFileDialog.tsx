import { useSignal } from "@preact/signals";

import WaveBars from "#/components/ui/WaveBars.tsx";
import { useEditorModels } from "#/pages/editor/models.ts";

interface RemoveFileDialogProps {
  fileId: string | null;
  onClose: () => void;
  onRemoved?: () => void;
}

export default function RemoveFileDialog({ fileId, onClose, onRemoved }: RemoveFileDialogProps) {
  const { fileTrees } = useEditorModels();
  const error = useSignal<string | null>(null);
  const submitting = useSignal(false);
  const tree = fileTrees.current.value;
  const open = fileId !== null;

  function close(): void {
    error.value = null;
    onClose();
  }

  async function onSubmit(e: Event) {
    e.preventDefault();
    const removing = fileId;
    if (tree === null || removing === null || submitting.value) return;
    submitting.value = true;
    error.value = null;
    try {
      await tree.remove(removing);
      close();
      onRemoved?.();
    } catch (err) {
      error.value = err instanceof Error ? err.message : "Failed to remove the file";
    } finally {
      submitting.value = false;
    }
  }

  return (
    <form
      class={`dropdown dropdown--detached ${open ? "is-open" : ""}`}
      onSubmit={onSubmit}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div class="menu">
        <div class="form" data-stagger>
          <div class="col-span-2">Remove &ldquo;{tree?.pathOf(fileId)}&rdquo;?</div>
          {/* TODO -- rethink how errors surface: dialogs, forms and toasts all differ */}
          {error.value && (
            <div class="col-span-2 text-[0.8rem] text-red-400" role="alert">
              {error.value}
            </div>
          )}
        </div>
      </div>
      <div class="flex justify-end gap-4">
        <button type="button" class="btn btn--solid" onClick={close} disabled={submitting.value}>
          Cancel
        </button>
        <button type="submit" class="btn btn--accent relative" disabled={submitting.value}>
          {submitting.value ? "Removing..." : "Remove"}
          <WaveBars fill amplitude={submitting.value ? 1 : 0} />
        </button>
      </div>
    </form>
  );
}
