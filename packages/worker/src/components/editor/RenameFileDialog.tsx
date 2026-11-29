import { type Signal, useSignal } from "@preact/signals";
import { useLayoutEffect } from "preact/hooks";

import WaveBars from "#/components/ui/WaveBars.tsx";
import { useEditorModels } from "#/pages/editor/models.ts";

interface RenameFileDialogProps {
  fileId: Signal<string | null>;
  onRenamed?: () => void;
}

export default function RenameFileDialog({ fileId, onRenamed }: RenameFileDialogProps) {
  const { fileTrees } = useEditorModels();
  const path = useSignal("");
  const error = useSignal<string | null>(null);
  const submitting = useSignal(false);
  const tree = fileTrees.current.value;
  const current = tree?.pathOf(fileId.value) ?? null;
  const open = current !== null;

  useLayoutEffect(() => {
    if (current === null) return;
    path.value = current;
    const input = document.getElementById("rename-file-path");
    if (input instanceof HTMLInputElement) {
      input.focus({ preventScroll: true });
      input.select();
    }
  }, [fileId.value]);

  function close(): void {
    fileId.value = null;
    error.value = null;
  }

  async function onSubmit(e: Event) {
    e.preventDefault();
    const renaming = fileId.value;
    const next = path.value.trim();
    if (tree === null || renaming === null || next === "" || submitting.value) return;
    if (next === current) return close();
    submitting.value = true;
    error.value = null;
    try {
      await tree.rename(renaming, next);
      close();
      onRenamed?.();
    } catch (err) {
      error.value = err instanceof Error ? err.message : "Failed to rename the file";
    } finally {
      submitting.value = false;
    }
  }

  return (
    <form
      class={`dropdown dropdown--detached ${open ? "is-open" : ""}`}
      autocomplete="off"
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
          <div class="col-span-2">Rename &ldquo;{current}&rdquo;</div>
          <label for="rename-file-path">Path</label>
          <input
            id="rename-file-path"
            type="text"
            autocomplete="off"
            value={path.value}
            onInput={(e) => (path.value = e.currentTarget.value)}
          />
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
        <button
          type="submit"
          class="btn btn--accent relative"
          disabled={submitting.value || !path.value.trim()}
        >
          {submitting.value ? "Renaming..." : "Rename"}
          <WaveBars fill amplitude={submitting.value ? 1 : 0} />
        </button>
      </div>
    </form>
  );
}
