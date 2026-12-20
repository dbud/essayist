import { IndexedText } from "@essayist/core";
import { computed, createModel, signal } from "@preact/signals";
import type { EditorState } from "lexical";

import { editorStateToMarkdown, markdownToEditorState } from "#/editor/markdown.ts";

import type { FileContentData, FileDraftData, FileSnapshotData } from "./fileContent.data.ts";
import type { VersionKey } from "./fileSelection.ts";
import type { FileTree } from "./fileTree.ts";
import type { FileVersionData } from "./fileVersions.data.ts";
import createAsyncState from "./utils/asyncState.ts";
import { deepComputed } from "./utils/deepComputed.ts";
import { getJson, postJson, putJson } from "./utils/http.ts";

export const PENDING_VERSION_ID = "pending";

export const FileContentModel = createModel(
  (
    { wsId, fileId, versionId }: VersionKey,
    // the tree of the file, which creates a new file on its first save
    tree: Pick<FileTree, "create">,
    data?: FileContentData,
  ) => {
    const version = signal<FileSnapshotData | null>(data?.version ?? null);
    const draft = signal<FileDraftData | null>(data?.draft ?? null);
    // a file started here and not created yet; its first save creates it
    const pending = computed(() => versionId === PENDING_VERSION_ID && version.value === null);

    const initialContent = computed(
      () => draft.value?.content ?? version.value?.content ?? (pending.value ? "" : null),
    );
    const initialState = computed(() =>
      initialContent.value === null ? null : markdownToEditorState(initialContent.value),
    );
    const modifiedState = signal<EditorState | null>(null);

    function setModifiedState(state: EditorState): void {
      modifiedState.value = state;
    }

    const state = computed(() => modifiedState.value ?? initialState.value);

    const indexedMarkdown = deepComputed(() =>
      state.value ? editorStateToMarkdown(state.value) : new IndexedText(""),
    );
    const markdown = computed(() => indexedMarkdown.value.text);

    const dirty = computed(
      () => modifiedState.value !== null && markdown.value !== (initialContent.value ?? ""),
    );

    const [runLoad, { loading, error }] = createAsyncState();

    async function load(): Promise<void> {
      const params = new URLSearchParams({ wsId, fileId, versionId });
      const fresh = await runLoad(async () =>
        getJson<FileContentData>(`/api/workspaces/files/content?${params}`),
      );
      if (fresh) {
        version.value = fresh.version;
        draft.value = fresh.draft;
      }
    }

    if (data === undefined && !pending.value && !import.meta.env.SSR) void load();

    const [runSave, { loading: saving, error: saveError }] = createAsyncState();

    async function save(options?: { readonly keepalive?: boolean }): Promise<void> {
      const content = markdown.value;
      if (!dirty.value) return;
      if (pending.value) {
        if (content === "") return;
        await runSave(async () => {
          const created = await tree.create(fileId, content, options);
          version.value = { ...created.version, content, brief: {} };
        });
        return;
      }
      const base = version.value;
      if (base === null) return;
      // a newer version saved elsewhere refuses the draft, with its reason in saveError
      const result = await runSave(async () =>
        putJson<FileDraftData>(
          "/api/workspaces/files/draft",
          { wsId, fileId, baseVersionId: base.id, content },
          options,
        ),
      );
      if (result) draft.value = result;
    }

    const [runPromote, { loading: promoting, error: promoteError }] = createAsyncState();

    async function promote(): Promise<boolean> {
      const outcome = await runPromote(async () => {
        if (dirty.value) {
          await save();
          // save() reports through saveError; rethrow so promote surfaces the error
          if (saveError.value !== "") throw new Error(saveError.value);
        }
        const res = await postJson<FileVersionData>("/api/workspaces/files/promote", {
          wsId,
          fileId,
        });
        // the version copies the draft just saved, or the version it was edited from
        const brief = draft.value?.brief ?? version.value?.brief ?? {};
        version.value = { ...res, content: markdown.value, brief };
        draft.value = null;
        return true;
      });
      return outcome ?? false;
    }

    return {
      version,
      draft,
      pending,
      initialState,
      modifiedState,
      setModifiedState,
      state,
      indexedMarkdown,
      markdown,
      dirty,
      save,
      promote,
      promoting,
      promoteError,
      saving,
      saveError,
      load,
      loading,
      error,
    };
  },
);

export type FileContent = InstanceType<typeof FileContentModel>;
