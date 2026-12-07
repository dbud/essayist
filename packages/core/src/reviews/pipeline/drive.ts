import { Effect } from "effect";

import type { Files } from "#/files/service.ts";
import type { Marks } from "#/marks/service.ts";
import type { ModelClient } from "#/model/service.ts";
import { ReviewRuns } from "#/reviews/service.ts";
import type { TraceEvents } from "#/reviews/trace/service.ts";
import type { RunRef } from "#/reviews/types.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import type { ReviewObserver } from "./observer/types.ts";
import type { ReviewPacing } from "./pacing.ts";
import { resumeReviewRun } from "./runner.ts";

export type DriveServices = Files | Marks | ModelClient | ReviewPacing | ReviewRuns | TraceEvents;

/** True when the run settled or is gone, false when another driver holds it. */
export function driveReviewRun(
  { runId, wsId }: RunRef,
  observer: ReviewObserver,
): Effect.Effect<boolean, never, DriveServices> {
  return Effect.gen(function* () {
    const runs = yield* ReviewRuns;
    const run = yield* runs.getRun(runId);
    if (run.status !== "running") return true;
    yield* resumeReviewRun(runId, observer);
    return true;
  }).pipe(
    Effect.catchTag("ReviewLeaseTakenError", () => Effect.succeed(false)),
    Effect.catchTag("ReviewRunMissingError", () => Effect.succeed(true)),
    Effect.provideService(WorkspaceId, { wsId }),
  );
}
