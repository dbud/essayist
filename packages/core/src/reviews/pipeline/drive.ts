import { Effect, Result } from "effect";

import type { ReviewConfig } from "#/config/service.ts";
import type { Files } from "#/files/service.ts";
import type { Marks } from "#/marks/service.ts";
import type { ModelClient } from "#/model/service.ts";
import { tolerate } from "#/reviews/pipeline/observer/tolerate.ts";
import type { ReviewObserver } from "#/reviews/pipeline/observer/types.ts";
import type { ReviewPacing } from "#/reviews/pipeline/pacing.ts";
import { resolveReviewPassById } from "#/reviews/pipeline/resolve.ts";
import { resumeReviewRun } from "#/reviews/pipeline/runner.ts";
import { ReviewRuns } from "#/reviews/service.ts";
import type { TraceEvents } from "#/reviews/trace/service.ts";
import type { RunRef } from "#/reviews/types.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

export type DriveServices =
  | ReviewConfig
  | Files
  | Marks
  | ModelClient
  | ReviewPacing
  | ReviewRuns
  | TraceEvents;

/** True when the run settled or is gone, false when another driver holds it. */
export function driveReviewRun(
  { runId, wsId }: RunRef,
  observer: ReviewObserver,
): Effect.Effect<boolean, never, DriveServices> {
  return Effect.gen(function* () {
    const runs = yield* ReviewRuns;
    const run = yield* runs.getRun(runId);
    if (run.status !== "running") return true;
    // the run keeps the pass it was started with, so a pass that is gone or no longer resolves can
    // never finish it
    const pass = yield* Effect.result(resolveReviewPassById(run.reviewPassId));
    if (Result.isFailure(pass)) {
      const failed = yield* runs.failRun(runId, pass.failure.message);
      yield* tolerate(observer).onSettled(failed);
      return true;
    }
    yield* resumeReviewRun(pass.success, runId, observer);
    return true;
  }).pipe(
    Effect.catchTag("ReviewLeaseTakenError", () => Effect.succeed(false)),
    Effect.catchTag("ReviewRunMissingError", () => Effect.succeed(true)),
    Effect.provideService(WorkspaceId, { wsId }),
  );
}
