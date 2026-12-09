import { Effect } from "effect";
import { expect, test } from "vitest";

import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { RunDrivers, wakeStaleRuns } from "./drivers.ts";
import { ReviewPacing } from "./pipeline/pacing.ts";
import { ReviewRuns } from "./service.ts";
import { reviewedFile, runInWorkspace } from "./testing.ts";
import type { RunRef } from "./types.ts";

const PACING = { heartbeatMs: 30_000, staleMs: 75_000, retryMs: 90_000 };

test("wakeStaleRuns -- wakes the runs without a live driver, past a failed wake", async () => {
  const woken: RunRef[] = [];
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const { wsId } = yield* WorkspaceId;
      const first = yield* reviewedFile("one", "one.md");
      const second = yield* reviewedFile("two", "two.md");
      const claimed = yield* reviewedFile("three", "three.md");
      yield* ReviewRuns.use((runs) =>
        runs.claimRun(claimed.run.id, { owner: "driver", staleMs: PACING.staleMs }),
      );

      yield* wakeStaleRuns.pipe(
        Effect.provideService(ReviewPacing, PACING),
        Effect.provideService(RunDrivers, {
          wake: (ref) =>
            Effect.suspend(() => {
              woken.push(ref);
              return woken.length === 1 ? Effect.die(new Error("no driver")) : Effect.void;
            }),
        }),
      );

      expect(woken).toEqual([
        { runId: first.run.id, wsId },
        { runId: second.run.id, wsId },
      ]);
    }),
  );
});
