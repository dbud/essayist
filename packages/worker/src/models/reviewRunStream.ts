import type { ReviewProgress } from "@essayist/core";
import { createModel, effect, signal } from "@preact/signals";

import type { ReviewRunData } from "./reviewRuns.data.ts";

/** The live stream of a running review: its progress, and the run once it settles. */
export const ReviewRunStreamModel = createModel((wsId: string, runId: string) => {
  const progress = signal<ReviewProgress | null>(null);
  const settled = signal<ReviewRunData | null>(null);

  effect(() => {
    const source = new EventSource(`/api/streams/review-runs/${wsId}/${runId}`);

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
});

export type ReviewRunStream = InstanceType<typeof ReviewRunStreamModel>;
