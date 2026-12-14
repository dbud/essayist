import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";

import { ReviewRuns } from "#/reviews/service.ts";
import { collectReports, layerTestWorkspace, reviewedFile } from "#/reviews/testing.ts";
import type { RunRef } from "#/reviews/types.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { RunDrivers, wakeStaleRuns } from "./drivers.ts";
import { DEFAULT_REVIEW_PACING, ReviewPacing } from "./pacing.ts";

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect(
    "wakeStaleRuns -- wakes the runs without a live driver, and reports a failed wake",
    () =>
      Effect.gen(function* () {
        const woken: RunRef[] = [];
        const { reports, layer: layerReports } = collectReports();
        const { wsId } = yield* WorkspaceId;
        const first = yield* reviewedFile("one", "one.md");
        const second = yield* reviewedFile("two", "two.md");
        const claimed = yield* reviewedFile("three", "three.md");
        yield* ReviewRuns.use((runs) =>
          runs.claimRun(claimed.run.id, {
            owner: "driver",
            staleMs: DEFAULT_REVIEW_PACING.staleMs,
          }),
        );

        yield* wakeStaleRuns.pipe(
          Effect.provideService(ReviewPacing, DEFAULT_REVIEW_PACING),
          Effect.provideService(RunDrivers, {
            wake: (ref) =>
              Effect.suspend(() => {
                woken.push(ref);
                return woken.length === 1 ? Effect.die(new Error("no driver")) : Effect.void;
              }),
          }),
          Effect.provide(layerReports),
        );

        expect(woken).toEqual([
          { runId: first.run.id, wsId },
          { runId: second.run.id, wsId },
        ]);
        expect(reports).toEqual([["no driver", { runId: first.run.id, wsId }]]);
      }),
  );
});
