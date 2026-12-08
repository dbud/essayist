import { Effect, Option } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { ConfigMissingError } from "#/config/types.ts";
import { Files } from "#/files/service.ts";
import type { FileMissingError } from "#/files/types.ts";
import { readPass } from "#/reviews/pass/check.ts";
import { compilePass } from "#/reviews/pass/compile.ts";
import type { PassInvalidError } from "#/reviews/pass/document.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { ReviewRunActiveError, ReviewRuns } from "./service.ts";
import type { ReviewRun } from "./types.ts";

/** Starts a review of the latest text of a file, with the active pass. A running review is
 * refused, and the pass read and compiled, before the draft is saved, so a refused start saves
 * nothing. */
export function startReview(
  fileId: string,
): Effect.Effect<
  ReviewRun,
  ReviewRunActiveError | ConfigMissingError | PassInvalidError | FileMissingError,
  Files | ReviewConfig | ReviewRuns | WorkspaceId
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
    const pass = yield* config.getReviewPass(passId.value);
    const compiled = compilePass(yield* Effect.fromResult(readPass(pass.document)));

    const { version } = yield* Files.use((files) => files.promoteDraft(fileId));
    return yield* runs.createRun({
      fileId,
      versionId: version.id,
      reviewPassId: pass.id,
      compiled,
    });
  });
}
