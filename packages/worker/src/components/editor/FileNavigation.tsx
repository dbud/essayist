import { useSignal } from "@preact/signals";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-preact";

import Melt from "#/components/ui/Melt.tsx";
import ScrollArea from "#/components/ui/ScrollArea.tsx";
import Swap from "#/components/ui/Swap.tsx";
import Tip from "#/components/ui/Tip.tsx";
import WaveBars from "#/components/ui/WaveBars.tsx";
import { useBreakpoint } from "#/hooks/useBreakpoint.ts";
import { useClickOutside } from "#/hooks/useClickOutside.ts";
import type { TreeNode } from "#/models/fileTree.ts";
import { useEditorModels } from "#/pages/editor/models.ts";
import { formatRelativeTime } from "#/utils/format.ts";

import Breadcrumb from "./Breadcrumb.tsx";
import CreateFileDialog from "./CreateFileDialog.tsx";
import CreateWorkspaceDialog from "./CreateWorkspaceDialog.tsx";
import DeleteFileDialog from "./DeleteFileDialog.tsx";
import DeleteWorkspaceDialog from "./DeleteWorkspaceDialog.tsx";
import FileUploader from "./FileUploader.tsx";
import GoogleDocImporter from "./GoogleDocImporter.tsx";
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

/** The name of a file without the `.md` that every file ends in. */
function stemOf(name: string): string {
  return name.replace(/\.md$/, "");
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

type Dialog =
  | { kind: "createWorkspace" }
  | { kind: "deleteWorkspace" }
  | { kind: "createFile" }
  | { kind: "renameFile"; fileId: string }
  | { kind: "deleteFile"; fileId: string };

export default function FileNavigation() {
  const open = useSignal(false);
  const dialog = useSignal<Dialog | null>(null);
  const dismiss = () => (dialog.value = null);

  const close = () => {
    open.value = false;
    dismiss();
  };

  const ref = useClickOutside(close);
  const wide = useBreakpoint("md");

  const { workspaces, fileTrees, selected } = useEditorModels();
  const files = fileTrees.current.value;
  const selectedFileId = selected.value?.fileId ?? null;
  const selectedPath = files?.pathOf(selectedFileId) ?? null;
  const selectedWorkspace = workspaces.current.value?.name ?? null;
  const fileEntries = buildFileEntries(files?.tree.value.children ?? [], selectedFileId);
  const showNav = open.value && dialog.value === null;
  const shown = dialog.value;
  const ownsSelected = workspaces.currentRole.value === "owner";

  const folders = selectedPath?.split("/") ?? [];
  const selectedName = folders.pop() ?? null;

  const breadcrumbsTrigger = (
    <Swap on={`${selectedWorkspace}/${selectedPath}`}>
      <button
        type="button"
        class="btn min-w-0 max-w-lg"
        aria-expanded={open.value}
        onClick={() => (open.value = !open.value)}
      >
        <WaveBars fill amplitude={workspaces.loading.value ? 1 : 0} data-static />
        {selectedName === null ? (
          <span class="min-w-0 truncate">{selectedWorkspace}</span>
        ) : (
          <Breadcrumb
            path={[selectedWorkspace, ...folders].join(" / ")}
            name={stemOf(selectedName)}
          />
        )}
        <ChevronDown class="chevron shrink-0" data-static />
      </button>
    </Swap>
  );

  const listed = new Map(files?.files.value.map((entry) => [entry.file.id, entry]));

  const filesList = (
    <ul class="file-nav-files" data-stagger-on-add>
      {fileEntries.map(({ path, fileId, parts, selected: fileSelected, name: fileName }) => {
        const entry = listed.get(fileId);
        return (
          <li key={fileId} class="menu-item">
            <button
              type="button"
              class={`menu-btn group ${fileSelected ? "is-selected" : ""}`}
              aria-current={fileSelected ? "true" : undefined}
              onClick={() => {
                files?.select(fileId);
                close();
              }}
            >
              <span class="file-nav-preview">
                {entry?.preview.title != null && (
                  <span class="file-nav-title">{entry.preview.title}</span>
                )}
                {entry?.preview.opening && (
                  <span class="file-nav-opening">{entry.preview.opening}</span>
                )}
              </span>
              <span
                class={`flex items-center min-w-0 min-h-4 mt-auto ${fileSelected ? "pe-18" : ""}`}
              >
                {parts.map((p, i) => (
                  <span
                    key={i}
                    class={`shrink-0 whitespace-nowrap transition-colors ${p.redundant ? "text-current/50 group-hover:text-current" : ""}`}
                  >
                    {p.segment} /&nbsp;
                  </span>
                ))}
                <span class="break-words min-w-0">{stemOf(fileName)}</span>
                {/* The selected file has its icon buttons there. */}
                {!fileSelected && entry !== undefined && (
                  <span class="shrink-0 ms-auto ps-3 whitespace-nowrap">
                    {formatRelativeTime(Date.parse(entry.editedAt))}
                  </span>
                )}
              </span>
            </button>
            {fileSelected && (
              <div class="menu-item-actions">
                <button
                  type="button"
                  class="menu-item-action"
                  aria-label={`Rename ${path}`}
                  onClick={() => (dialog.value = { kind: "renameFile", fileId })}
                >
                  <Pencil />
                </button>
                <button
                  type="button"
                  class="menu-item-action"
                  aria-label={`Delete ${path}`}
                  onClick={() => (dialog.value = { kind: "deleteFile", fileId })}
                >
                  <Trash2 />
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );

  const projectActions = (
    <div class="file-nav-actions">
      <Melt class="flex">
        <button
          type="button"
          class="menu-btn"
          onClick={() => (dialog.value = { kind: "createFile" })}
        >
          <Plus />
          <span>New file&hellip;</span>
          <Tip>Start from a blank page.</Tip>
        </button>
      </Melt>
      <FileUploader />
      <GoogleDocImporter onImported={close} />
      {ownsSelected && (
        <button
          type="button"
          class="menu-btn ms-auto"
          aria-label="Delete project"
          onClick={() => (dialog.value = { kind: "deleteWorkspace" })}
        >
          <Trash2 />
          <span class="max-md:hidden">Delete project&hellip;</span>
        </button>
      )}
    </div>
  );

  const workspacesList = workspaces.list.value.flatMap(({ workspace: { id, name } }) => {
    const isCurrent = id === workspaces.selectedId.value;
    return [
      <li key={id} class="file-nav-project">
        <button
          type="button"
          class={`menu-btn ${isCurrent && selectedFileId === null ? "is-selected" : ""}`}
          aria-current={isCurrent ? "true" : undefined}
          onClick={() => workspaces.select(id)}
        >
          <span class="min-w-0">{name}</span>
          <ChevronRight class="chevron shrink-0 ms-auto" />
          <WaveBars
            fill
            amplitude={isCurrent && files?.loading.value ? 0.5 : 0}
            class="text-surface"
          />
        </button>
      </li>,
      isCurrent && !wide.value && (
        <li key="content" class="file-nav-content" data-fade-only>
          {fileEntries.length > 0 && filesList}
          {projectActions}
        </li>
      ),
    ];
  });

  return (
    <Melt class="inline-flex min-w-0 z-panel" ref={ref}>
      {breadcrumbsTrigger}

      <div class={`dropdown dropdown--origin-start ${showNav ? "is-open" : ""}`}>
        <div class="menu file-nav">
          <ScrollArea revealCurrent={showNav}>
            <ul class="file-nav-projects" data-stagger>
              {workspacesList}
              <li>
                <button
                  type="button"
                  class="menu-btn"
                  onClick={() => (dialog.value = { kind: "createWorkspace" })}
                >
                  <Plus />
                  <span>New project&hellip;</span>
                </button>
              </li>
            </ul>
          </ScrollArea>
          {wide.value && workspaces.current.value !== undefined && (
            <div class="file-nav-content" data-fade-only>
              {fileEntries.length > 0 && (
                <ScrollArea key={workspaces.selectedId.value} revealCurrent={showNav}>
                  {filesList}
                </ScrollArea>
              )}
              {projectActions}
            </div>
          )}
        </div>
      </div>

      <CreateWorkspaceDialog open={shown?.kind === "createWorkspace"} onClose={dismiss} />
      <DeleteWorkspaceDialog
        open={shown?.kind === "deleteWorkspace"}
        onClose={dismiss}
        onDeleted={close}
      />
      <DeleteFileDialog
        fileId={shown?.kind === "deleteFile" ? shown.fileId : null}
        onClose={dismiss}
        onDeleted={close}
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
