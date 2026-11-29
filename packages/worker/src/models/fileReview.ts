import { createModel, signal } from "@preact/signals";

import createAsyncState from "#/models/utils/asyncState.ts";
import { getJson } from "#/models/utils/http.ts";

import type { FileReviewData } from "./fileReview.data.ts";
import type { VersionKey } from "./fileSelection.ts";

/** The review a version of a file shows, with its marks; null before the first review. */
export const FileReviewModel = createModel(
  ({ wsId, fileId, versionId }: VersionKey, data?: FileReviewData) => {
    const latest = signal<FileReviewData>(data ?? null);

    const [runLoad, { loading, error }] = createAsyncState();

    async function load(): Promise<void> {
      const params = new URLSearchParams({ wsId, fileId, versionId });
      const fresh = await runLoad(async () =>
        getJson<FileReviewData>(`/api/workspaces/files/review?${params}`),
      );
      if (fresh !== undefined) latest.value = fresh;
    }

    if (data === undefined && !import.meta.env.SSR) void load();

    return { latest, load, loading, error };
  },
);

export type FileReview = InstanceType<typeof FileReviewModel>;
