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
 * Drives a run until it settles. Returns true when the run settled or is gone, and false when
 * another driver holds it or the drive crashed, so the caller can try again later.
 */
export const driveReviewRun = Effect.fn("driveReviewRun")(
  function* ({ runId }: RunRef, observer: ReviewObserver) {
    const runs = yield* ReviewRuns;
    const run = yield* runs.getRun(runId);
    if (run.status !== "running") return true;
    yield* resumeReviewRun(runId, observer);
    return true;
  },
  Effect.catchTag("ReviewLeaseTakenError", () => Effect.succeed(false)),
  Effect.catchTag("ReviewRunMissingError", () => Effect.succeed(true)),
  Effect.withErrorReporting({ defectsOnly: true }),
  Effect.catchDefect((defect) =>
    Effect.as(Effect.logError("review drive crashed", Cause.die(defect)), false),
  ),
  (drive, { runId, wsId }) =>
    drive.pipe(Effect.annotateLogs({ runId, wsId }), Effect.provideService(WorkspaceId, { wsId })),
);
