import { Cause, Effect } from "effect";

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

/**
 * True when the run settled or is gone. False when another driver holds it or the drive crashed, so
 * the caller can try again later.
 */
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
    Effect.catchDefect((defect) =>
      Effect.as(Effect.logError("review drive crashed", Cause.die(defect)), false),
    ),
    Effect.annotateLogs({ runId }),
    Effect.provideService(WorkspaceId, { wsId }),
  );
}
