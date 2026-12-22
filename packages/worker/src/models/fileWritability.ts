import { computed, type ReadonlySignal } from "@preact/signals";

import { PENDING_VERSION_ID } from "./fileContent.ts";
import type { FileSelection } from "./fileSelection.ts";
import type { FileVersionsByKey } from "./fileVersionsByKey.ts";

interface FileWritabilityDeps {
  selected: ReadonlySignal<FileSelection | null>;
  fileVersions: FileVersionsByKey;
}

export function createFileWritability({
  selected,
  fileVersions,
}: FileWritabilityDeps): ReadonlySignal<boolean> {
  return computed(() => {
    const selection = selected.value;
    // The versions list is append-ordered, so the newest is last.
    return (
      selection !== null &&
      (selection.versionId === PENDING_VERSION_ID ||
        selection.versionId === fileVersions.current.value?.versions.value.at(-1)?.id)
    );
  });
}
