import { type Signal, useSignal } from "@preact/signals";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-preact";

import Melt from "#/components/ui/Melt.tsx";
import Swap from "#/components/ui/Swap.tsx";
import WaveBars from "#/components/ui/WaveBars.tsx";
import { useClickOutside } from "#/hooks/useClickOutside.ts";
import { useOutgoing } from "#/hooks/useOutgoing.ts";
import type { TreeNode } from "#/models/fileTree.ts";
import { useEditorModels } from "#/pages/editor/models.ts";

import CreateFileDialog from "./CreateFileDialog.tsx";
import CreateWorkspaceDialog from "./CreateWorkspaceDialog.tsx";
import DeleteWorkspaceDialog from "./DeleteWorkspaceDialog.tsx";
import FileUploader from "./FileUploader.tsx";
import GoogleDocImporter from "./GoogleDocImporter.tsx";
import RemoveFileDialog from "./RemoveFileDialog.tsx";
import RenameFileDialog from "./RenameFileDialog.tsx";

interface PathPart {
  segment: string;
  redundant: boolean;
}

interface FileEntry {
  parts: PathPart[];
  name: string;
  path: string;
  fileId: string;
  selected: boolean;
}

function buildFileEntries(nodes: TreeNode[], selectedFileId: string | null): FileEntry[] {
  const result: FileEntry[] = [];
  let prevSegments: string[] = [];

  function walk(subtree: TreeNode[], segments: string[]) {
    for (const { name, path, fileId, children } of subtree) {
      if (fileId !== null) {
        const parts: PathPart[] = segments.map((segment, i) => ({
          segment,
          redundant: prevSegments.length > i && prevSegments[i] === segment,
        }));
        prevSegments = [...segments];
        result.push({
          parts,
          name,
          path,
          fileId,
          selected: fileId === selectedFileId,
        });
      } else {
        walk(children, [...segments, name]);
      }
    }
  }

  walk(nodes, []);
  return result;
}

interface FileNavigationProps {
  open: Signal<boolean>;
}

type Dialog =
  | { kind: "createWorkspace" }
  | { kind: "deleteWorkspace" }
  | { kind: "createFile" }
  | { kind: "renameFile"; fileId: string }
  | { kind: "removeFile"; fileId: string };

export default function FileNavigation({ open }: FileNavigationProps) {
  const dialog = useSignal<Dialog | null>(null);
  const dismiss = () => (dialog.value = null);

  const close = () => {
    open.value = false;
    dismiss();
  };

  const ref = useClickOutside(close);

  const { workspaces, fileTrees, selected } = useEditorModels();
  const files = fileTrees.current.value;
  const selectedFileId = selected.value?.fileId ?? null;
  const selectedPath = files?.pathOf(selectedFileId) ?? null;
  const selectedWorkspace = workspaces.current.value?.name ?? null;
  const fileEntries = buildFileEntries(files?.tree.value.children ?? [], selectedFileId);
  const showNav = open.value && dialog.value === null;
  const shown = dialog.value;
  const ownsSelected = workspaces.currentRole.value === "owner";

  const split = selectedPath === null ? -1 : selectedPath.lastIndexOf("/");
  const folder = selectedPath?.slice(0, split + 1);
  const selectedName = selectedPath?.slice(split + 1) ?? null;

  const breadcrumbsTrigger = (
    <Swap on={`${selectedWorkspace}/${selectedPath}`}>
      <button
        type="button"
        class="btn min-w-0 max-w-lg"
        aria-expanded={open.value}
        onClick={() => (open.value = !open.value)}
      >
        <WaveBars fill amplitude={workspaces.loading.value ? 1 : 0} data-static />
        <span class="flex min-w-0 flex-col items-start leading-tight">
          {selectedName !== null && (
            <span class="max-w-full truncate text-[0.65rem]">
              {selectedWorkspace} / {folder}
            </span>
          )}
          <span class="max-w-full truncate">{selectedName ?? selectedWorkspace}</span>
        </span>
        <ChevronDown class="shrink-0" data-static />
      </button>
    </Swap>
  );

  const createFile = (
    <div class="menu self-start">
      <ul class="menu-rows" data-stagger>
        <li>
          <button
            type="button"
            class="menu-btn"
            onClick={() => (dialog.value = { kind: "createFile" })}
            data-tooltip="Start writing from scratch"
          >
            <Plus />
            <span>New file&hellip;</span>
          </button>
        </li>
        <li>
          <FileUploader />
        </li>
        <li>
          <GoogleDocImporter onImported={close} />
        </li>
      </ul>
    </div>
  );

  const deleteWorkspace = ownsSelected && (
    <button
      type="button"
      class="btn btn--solid self-start"
      onClick={() => (dialog.value = { kind: "deleteWorkspace" })}
    >
      <Trash2 />
      <span>Delete project&hellip;</span>
    </button>
  );

  const filesList = (isOpen: boolean) => (
    <div
      class={`dropdown dropdown--right dropdown--bridged dropdown--fit max-w-96 ${isOpen ? "is-open" : ""}`}
    >
      <span class="dropdown-bridge" aria-hidden="true" />
      {fileEntries.length > 0 && (
        <div class="menu menu--wrap">
          <ul class="menu-rows" data-stagger>
            {fileEntries.map(({ path, fileId, parts, selected: fileSelected, name: fileName }) => (
              <li key={fileId} class="flex gap-2">
                <button
                  type="button"
                  class={`menu-btn group ${fileSelected ? "is-selected" : ""}`}
                  onClick={() => {
                    files?.select(fileId);
                    close();
                  }}
                >
                  <span class="flex gap-1">
                    {parts.map((p, i) => (
                      <span
                        key={i}
                        class={`shrink-0 whitespace-nowrap transition-colors ${p.redundant ? "text-current/50 group-hover:text-current" : ""}`}
                      >
                        {p.segment}
                        <span class="pl-1">/</span>
                      </span>
                    ))}
                    <span class="break-words min-w-0">{fileName}</span>
                  </span>
                </button>
                <button
                  type="button"
                  class="menu-btn menu-action"
                  aria-label={`Rename ${path}`}
                  onClick={() => (dialog.value = { kind: "renameFile", fileId })}
                >
                  <Pencil />
                </button>
                <button
                  type="button"
                  class="menu-btn menu-action"
                  aria-label={`Remove ${path}`}
                  onClick={() => (dialog.value = { kind: "removeFile", fileId })}
                >
                  <Trash2 />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {createFile}
      {deleteWorkspace}
    </div>
  );

  const createWorkspace = (
    <button
      type="button"
      class="btn btn--solid self-start"
      onClick={() => (dialog.value = { kind: "createWorkspace" })}
    >
      <Plus />
      <span>New project&hellip;</span>
    </button>
  );

  // The files of the previous project close while the new ones open.
  const filesFor = useOutgoing(workspaces.selectedId.value, (current) =>
    filesList(current && showNav),
  );

  const workspacesList = workspaces.list.value.map(({ workspace: { id, name } }) => {
    const isSelected = id === workspaces.selectedId.value;
    return (
      <li class="relative flex" key={id}>
        <button
          type="button"
          class={`menu-btn min-w-48 ${isSelected ? "is-selected" : ""}`}
          onClick={() => workspaces.select(id)}
        >
          {name}
          {isSelected && <ChevronRight class="absolute right-1" />}
          <WaveBars
            fill
            amplitude={isSelected && files?.loading.value ? 0.5 : 0}
            class="text-surface"
          />
        </button>
        {filesFor(id)}
      </li>
    );
  });

  return (
    <Melt class="inline-flex min-w-0 z-panel" ref={ref}>
      {breadcrumbsTrigger}

      <div class={`dropdown dropdown--detached ${showNav ? "is-open" : ""}`}>
        <div class="menu">
          <ul class="menu-rows" data-stagger>
            {workspacesList}
          </ul>
        </div>
        {createWorkspace}
      </div>

      <CreateWorkspaceDialog open={shown?.kind === "createWorkspace"} onClose={dismiss} />
      <DeleteWorkspaceDialog
        open={shown?.kind === "deleteWorkspace"}
        onClose={dismiss}
        onDeleted={close}
      />
      <RemoveFileDialog
        fileId={shown?.kind === "removeFile" ? shown.fileId : null}
        onClose={dismiss}
        onRemoved={close}
      />
      <RenameFileDialog
        fileId={shown?.kind === "renameFile" ? shown.fileId : null}
        onClose={dismiss}
        onRenamed={close}
      />
      <CreateFileDialog open={shown?.kind === "createFile"} onClose={dismiss} onCreated={close} />
    </Melt>
  );
}
