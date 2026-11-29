import { useSignal } from "@preact/signals";
import { useLayoutEffect } from "preact/hooks";

import { useEditorModels } from "#/pages/editor/models.ts";

interface CreateFileDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
}

/** Create-form panel in the navigation melt slot: the menus yield its place while open. */
export default function CreateFileDialog({ open, onClose, onCreated }: CreateFileDialogProps) {
  const { fileTrees } = useEditorModels();
  const name = useSignal("");

  useLayoutEffect(() => {
    if (open) document.getElementById("create-file-name")?.focus({ preventScroll: true });
  }, [open]);

  function onSubmit(e: Event) {
    e.preventDefault();
    const trimmed = name.value.trim();
    if (!trimmed) return;
    fileTrees.current.value?.startPending(trimmed);
    name.value = "";
    onClose();
    onCreated?.();
  }

  return (
    <form
      class={`dropdown dropdown--detached ${open ? "is-open" : ""}`}
      autocomplete="off"
      onSubmit={onSubmit}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div class="menu">
        <div class="form" data-stagger>
          <div class="col-span-2">New file</div>
          <label for="create-file-name">Name</label>
          <input
            id="create-file-name"
            type="text"
            placeholder="e.g. Essay draft"
            autocomplete="off"
            value={name.value}
            onInput={(e) => (name.value = e.currentTarget.value)}
          />
        </div>
      </div>
      <div class="flex justify-end gap-4">
        <button type="button" class="btn btn--solid" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" class="btn btn--accent" disabled={!name.value.trim()}>
          Create
        </button>
      </div>
    </form>
  );
}
