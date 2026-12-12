import type { ReviewProgress } from "@essayist/core";
import { createModel, effect, signal } from "@preact/signals";

import type { ReviewRunData, ReviewStreamDetail } from "./reviewRuns.data.ts";

/** The live stream of a running review: its progress, and the run once it settles. */
export const ReviewRunStreamModel = createModel(
  (wsId: string, runId: string, detail: ReviewStreamDetail) => {
    const progress = signal<ReviewProgress | null>(null);
    const settled = signal<ReviewRunData | null>(null);

    effect(() => {
      const query = detail === "trace" ? "?detail=trace" : "";
      const source = new EventSource(`/api/streams/review-runs/${wsId}/${runId}${query}`);

      // Frames are cast like api responses: the server validates what it sends.
      source.addEventListener("progress", (event) => {
        progress.value = JSON.parse(event.data) as ReviewProgress;
      });
      source.addEventListener("done", (event) => {
        source.close();
        settled.value = JSON.parse(event.data) as ReviewRunData;
      });

      return () => source.close();
    });

    return { progress, settled };
  },
);

export type ReviewRunStream = InstanceType<typeof ReviewRunStreamModel>;
