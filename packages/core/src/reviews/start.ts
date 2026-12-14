import { Effect, Option } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { ConfigMissingError } from "#/config/types.ts";
import { Files } from "#/files/service.ts";
import { type CheckedPass, readPass } from "#/reviews/pass/check.ts";
import { compilePass } from "#/reviews/pass/compile.ts";
import type { RunInputValues } from "#/reviews/pass/document.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { RunDrivers } from "./drive/drivers.ts";
import { ReviewRunActiveError, ReviewRuns } from "./service.ts";

/** Creates a run of a pass on a version of a file, with values for its inputs, and wakes its
 * driver. */
export const startRun = Effect.fn("startRun")(function* ({
  pass,
  inputs,
  ...target
}: {
  readonly fileId: string;
  readonly versionId: string;
  readonly reviewPassId: string;
  readonly pass: CheckedPass;
  readonly inputs?: RunInputValues;
}) {
  const { wsId } = yield* WorkspaceId;
  const run = yield* ReviewRuns.use((runs) =>
    runs.createRun({ ...target, compiled: compilePass(pass, inputs) }),
  );
  yield* RunDrivers.use((drivers) => drivers.wake({ runId: run.id, wsId }));
  return run;
});

/**
 * Starts a review of the latest text of a file with the active pass. Checks for a running review
 * and an invalid pass before saving the draft, so a refused start saves nothing.
 */
export const startReview = Effect.fn("startReview")(function* (fileId: string) {
  const runs = yield* ReviewRuns;
  const running = (yield* runs.listRuns(fileId)).find((run) => run.status === "running");
  if (running !== undefined) {
    return yield* Effect.fail(new ReviewRunActiveError({ runId: running.id }));
  }

  const config = yield* ReviewConfig;
  const passId = yield* config.findActiveReviewPassId();
  if (Option.isNone(passId)) {
    return yield* Effect.fail(new ConfigMissingError({ what: "active review pass" }));
  }
  const { document } = yield* config.getReviewPass(passId.value);
  const pass = yield* Effect.fromResult(readPass(document));

  const { version } = yield* Files.use((files) => files.promoteDraft(fileId));
  return yield* startRun({ fileId, versionId: version.id, reviewPassId: passId.value, pass });
});
