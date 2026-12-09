import { Effect, Option } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { ConfigMissingError } from "#/config/types.ts";
import { Files } from "#/files/service.ts";
import type { FileMissingError } from "#/files/types.ts";
import { type CheckedPass, readPass } from "#/reviews/pass/check.ts";
import { compilePass } from "#/reviews/pass/compile.ts";
import type { PassInvalidError } from "#/reviews/pass/document.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { RunDrivers } from "./drivers.ts";
import { ReviewRunActiveError, ReviewRuns } from "./service.ts";
import type { ReviewRun } from "./types.ts";

/** Creates a run of a pass on a version of a file, and wakes its driver. */
export function startRun({
  pass,
  ...target
}: {
  readonly fileId: string;
  readonly versionId: string;
  readonly reviewPassId: string;
  readonly pass: CheckedPass;
}): Effect.Effect<
  ReviewRun,
  ReviewRunActiveError | FileMissingError,
  ReviewRuns | RunDrivers | WorkspaceId
> {
  return Effect.gen(function* () {
    const { wsId } = yield* WorkspaceId;
    const run = yield* ReviewRuns.use((runs) =>
      runs.createRun({ ...target, compiled: compilePass(pass) }),
    );
    yield* RunDrivers.use((drivers) => drivers.wake({ runId: run.id, wsId }));
    return run;
  });
}

/**
 * Starts a review of the latest text of a file with the active pass. Checks for a running review
 * and an invalid pass before saving the draft, so a refused start saves nothing.
 */
export function startReview(
  fileId: string,
): Effect.Effect<
  ReviewRun,
  ReviewRunActiveError | ConfigMissingError | PassInvalidError | FileMissingError,
  Files | ReviewConfig | ReviewRuns | RunDrivers | WorkspaceId
> {
  return Effect.gen(function* () {
    const runs = yield* ReviewRuns;
    const running = (yield* runs.listRuns(fileId)).find((run) => run.status === "running");
    if (running !== undefined) {
      return yield* Effect.fail(new ReviewRunActiveError({ runId: running.id }));
    }

    const config = yield* ReviewConfig;
    const passId = yield* config.getActiveReviewPassId();
    if (Option.isNone(passId)) {
      return yield* Effect.fail(new ConfigMissingError({ what: "active review pass" }));
    }
    const { document } = yield* config.getReviewPass(passId.value);
    const pass = yield* Effect.fromResult(readPass(document));

    const { version } = yield* Files.use((files) => files.promoteDraft(fileId));
    return yield* startRun({ fileId, versionId: version.id, reviewPassId: passId.value, pass });
  });
}
