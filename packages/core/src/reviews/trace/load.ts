import { Effect } from "effect";

import { type ReviewRunMissingError, ReviewRuns } from "#/reviews/service.ts";
import type { ReviewPlan, ReviewRun } from "#/reviews/types.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { TraceEvents } from "./service.ts";
import type { TraceEvent } from "./types.ts";

/** The stored trace of a run with the plan compiled when it started. */
export function loadTrace(
  run: Pick<ReviewRun, "id">,
): Effect.Effect<
  { readonly plan: ReviewPlan; readonly trace: readonly TraceEvent[] },
  ReviewRunMissingError,
  ReviewRuns | TraceEvents | WorkspaceId
> {
  return Effect.gen(function* () {
    const { plan } = yield* ReviewRuns.use((runs) => runs.getCompiledPass(run.id));
    const trace = yield* TraceEvents.use((traces) => traces.get(run.id));
    return { plan, trace };
  });
}
