import { useSignal } from "@preact/signals";
import { Download } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";

import Melt from "#/components/ui/Melt.tsx";
import Tip from "#/components/ui/Tip.tsx";
import WaveBars from "#/components/ui/WaveBars.tsx";
import type { FileTree, PickerDoc } from "#/models/fileTree.ts";
import { batchFailureMessage, formatBatchResult } from "#/models/utils/batch.ts";
import { showToast, showTaskToast } from "#/models/utils/toast.ts";
import { useEditorModels } from "#/pages/editor/models.ts";
import { formatCount } from "#/utils/format.ts";

interface PickedMessage {
  type: "picked";
  docs: PickerDoc[];
}

interface GoogleDocImporterProps {
  onImported?: () => void;
}

export default function GoogleDocImporter({ onImported }: GoogleDocImporterProps) {
  const importing = useSignal(false);
  const treeRef = useRef<FileTree | null>(null);
  const { fileTrees } = useEditorModels();

  async function runImport(docs: PickerDoc[]) {
    if (importing.value) {
      showToast("An import is already running");
      return;
    }
    const tree = treeRef.current;
    if (tree === null) {
      showToast("No workspace selected", "error");
      return;
    }
    importing.value = true;
    const task = showTaskToast(`Importing ${formatCount(docs.length, "document")}…`);
    try {
      const result = await tree.importDocs(docs, (index, name) =>
        task.step(`Importing ${index + 1}/${docs.length}: ${name}…`, {
          done: index,
          total: docs.length,
        }),
      );
      task.settle(formatBatchResult("Imported", result, "document"), result.failed.length === 0);
      if (docs.length === 1 && result.ok === 1) {
        onImported?.();
      }
    } catch (err) {
      task.settle(batchFailureMessage(err, "Imported", "document"), false);
    } finally {
      importing.value = false;
    }
  }

  // The Picker runs in a separate tab; it postMessages the picked docs back.
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.origin !== globalThis.location.origin) return;
      const data = e.data as PickedMessage | undefined;
      if (data?.type !== "picked" || !Array.isArray(data.docs)) return;
      void runImport(data.docs);
    }
    globalThis.addEventListener("message", onMessage);
    return () => globalThis.removeEventListener("message", onMessage);
  }, []);

  function handleImport() {
    if (importing.value) return;
    treeRef.current = fileTrees.current.value ?? null;
    globalThis.open("/import/google-docs", "_blank");
  }

  return (
    <Melt class="flex">
      <button
        type="button"
        class="menu-btn"
        onClick={handleImport}
        disabled={importing.value}
        aria-label="Import from Google Docs"
      >
        <Download />
        <span class="max-md:hidden">Import from Google Docs&hellip;</span>
        <WaveBars fill amplitude={importing.value ? 1 : 0} />
        <Tip>Choose from your Google Drive in a new tab.</Tip>
      </button>
    </Melt>
  );
}
