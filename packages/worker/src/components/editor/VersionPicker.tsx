import { useSignal } from "@preact/signals";
import { assertExists } from "@std/assert";
import { sortBy } from "@std/collections";
import { ChevronDown, CircleDashed, LockKeyhole, PencilLine } from "lucide-preact";

import { useAppState } from "#/app/state.ts";
import { CircleCheckIcon, CountdownRingIcon } from "#/components/ui/icons.tsx";
import Melt from "#/components/ui/Melt.tsx";
import ScrollArea from "#/components/ui/ScrollArea.tsx";
import Swap from "#/components/ui/Swap.tsx";
import WaveBars from "#/components/ui/WaveBars.tsx";
import { useBooting } from "#/hooks/useBooting.ts";
import { useClickOutside } from "#/hooks/useClickOutside.ts";
import { useCountdown } from "#/hooks/useCountdown.ts";
import { useTick } from "#/hooks/useTick.ts";
import { PENDING_VERSION_ID, type FileContent } from "#/models/fileContent.ts";
import { usePreferences } from "#/models/preferences.ts";
import { showToast } from "#/models/utils/toast.ts";
import { useEditorModels } from "#/pages/editor/models.ts";
import { formatDateTime, formatRelativeTime } from "#/utils/format.ts";
import { META_KEY } from "#/utils/platform.ts";

function useFileLoading(): boolean {
  const booting = useBooting();
  const file = useEditorModels().fileContents.current.value;
  assertExists(file, "VersionPicker mounts only with a file");
  return file.loading.value || file.state.value === null || booting.value;
}

function VersionChip({ createdAt, lock }: { createdAt: string; lock?: boolean }) {
  const { timeZone } = useAppState();
  return (
    <span class="inline-flex items-center gap-1">
      {lock && <LockKeyhole />}
      <span class="leading-none">{formatDateTime(Date.parse(createdAt), timeZone)}</span>
    </span>
  );
}

// Counts down to the scheduled autosave: the ring drains with the time remaining since the last
// edit, reaching empty as the save fires. The dashed spinner takes over when autosave is off.
function SaveArc({ file, intervalSeconds }: { file: FileContent; intervalSeconds: number }) {
  const fraction = useCountdown(file.markdown, intervalSeconds);
  return <CountdownRingIcon fraction={fraction.value} />;
}

export default function VersionPicker() {
  const open = useSignal(false);
  const close = () => (open.value = false);
  const ref = useClickOutside(open.value ? close : undefined);

  const { fileContents, fileTrees, selected, fileVersions, writable } = useEditorModels();
  const file = fileContents.current.value;
  assertExists(file, "VersionPicker mounts only with a file");
  const versions = fileVersions.current.value;
  const selection = selected.value;
  const versionId = selection?.versionId ?? null;
  const list = sortBy(versions?.versions.value ?? [], (version) => version.seq, {
    order: "desc",
  });
  const hasVersions = list.length > 0;
  const selectedVersion = versions?.byId(versionId);
  const pending = useFileLoading();
  useTick(30_000);
  const { autoSave, autoSaveInterval } = usePreferences();
  const active = file.saving.value || pending;

  const saving = file.saving.value;
  const saveError = file.saveError.value;
  const dirty = file.dirty.value;
  const { draft, version: currentVersion } = file;
  const savedAt = pending ? undefined : (draft.value?.updatedAt ?? currentVersion.value?.createdAt);
  const isPendingVersion = file.pending.value;
  const saved = !pending && !saving && !dirty;

  const action = isPendingVersion ? "Created" : "Saved";
  // The key doubles as the rendered label: a swap fires exactly when the pill text changes,
  // relative time included.
  const [saveState, label] = (() => {
    if (pending) return ["pending", null] as const;
    if (saving) return ["saving", "Saving..."] as const;
    if (dirty && saveError) return ["failed", "Save failed"] as const;
    if (dirty) {
      return autoSave.value
        ? (["dirty", "Save pending..."] as const)
        : ([
            "kbd",
            <span class="inline-flex items-baseline gap-1">
              <kbd>{META_KEY}</kbd>
              <kbd>S</kbd> to save changes
            </span>,
          ] as const);
    }
    const text =
      savedAt === undefined ? action : `${action} ${formatRelativeTime(Date.parse(savedAt))}`;
    return [text, text] as const;
  })();
  const state = writable.value ? saveState : `pinned-${versionId ?? ""}`;

  const promotable =
    writable.value &&
    selection?.versionId !== PENDING_VERSION_ID &&
    (file.draft.value !== null || file.dirty.value);

  async function promoteDraft(dismiss: () => void): Promise<void> {
    dismiss();
    assertExists(file, "the promoted file exists");
    const promoted = await file.promote();
    if (!promoted) {
      showToast(file.promoteError.value || "Failed to save version", "error");
      return;
    }
    void fileTrees.current.value?.load();
    void versions?.load();
  }

  return (
    <Melt class="inline-flex z-toolbar" ref={ref}>
      <Swap on={state}>
        <button
          type="button"
          class="btn relative min-w-36 compact:min-w-0"
          aria-label={writable.value && typeof label === "string" ? label : undefined}
          aria-expanded={hasVersions ? open.value : false}
          onClick={() => {
            if (hasVersions) open.value = !open.value;
          }}
        >
          <WaveBars fill amplitude={active ? 1 : 0} data-static />
          {!writable.value && selectedVersion ? (
            <VersionChip createdAt={selectedVersion.createdAt} lock />
          ) : (
            <>
              <span class={`swap--rotate${pending ? " invisible" : ""}`}>
                {saved ? (
                  <CircleCheckIcon />
                ) : autoSave.value ? (
                  <SaveArc file={file} intervalSeconds={autoSaveInterval.value} />
                ) : (
                  <CircleDashed class="text-(--btn-highlight-ink) animate-[spin_3s_linear_infinite]" />
                )}
              </span>
              {!pending && label && <span class="compact:hidden">{label}</span>}
            </>
          )}
          {hasVersions && (
            <ChevronDown class={`chevron${pending ? " invisible" : ""}`} data-static />
          )}
        </button>
      </Swap>
      {hasVersions && (
        <div class={`dropdown ${open.value ? "is-open" : ""}`}>
          <div class="menu">
            <ScrollArea revealCurrent={open.value}>
              <ul class="menu-rows" data-stagger>
                {list.map((version, i) => (
                  <li key={version.id}>
                    <button
                      type="button"
                      class={`menu-btn ${version.id === versionId ? "is-selected" : ""}`}
                      aria-current={version.id === versionId ? "true" : undefined}
                      onClick={() => {
                        fileTrees.current.value?.selectVersion(version.id);
                        close();
                      }}
                    >
                      <span class="flex flex-col items-start leading-tight">
                        <span class="flex items-center gap-1">
                          {i === 0 && <PencilLine class="size-3" />}
                          <VersionChip createdAt={version.createdAt} />
                        </span>
                        {i === 0 &&
                          draft.value !== null &&
                          Date.parse(draft.value.updatedAt) >
                            Date.parse(version.createdAt) + 60_000 && (
                            <span class="text-xs">
                              draft saved {formatRelativeTime(Date.parse(draft.value.updatedAt))}
                            </span>
                          )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </ScrollArea>
          </div>
          {import.meta.env.DEV && promotable ? (
            <button type="button" class="btn btn--solid" onClick={() => void promoteDraft(close)}>
              Save version
            </button>
          ) : null}
        </div>
      )}
    </Melt>
  );
}
