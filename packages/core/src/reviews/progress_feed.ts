import { Effect } from "effect";

import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { type ProgressFeed, progressFeed } from "./progress.ts";
import { type ReviewRunMissingError, ReviewRuns } from "./service.ts";
import { TraceEvents } from "./trace/service.ts";
import type { ReviewRun } from "./types.ts";

/** The progress feed of a run, from the plan compiled when it started and its stored trace. */
export function loadProgressFeed(
  run: Pick<ReviewRun, "id">,
): Effect.Effect<ProgressFeed, ReviewRunMissingError, ReviewRuns | TraceEvents | WorkspaceId> {
  return Effect.gen(function* () {
    const { plan } = yield* ReviewRuns.use((runs) => runs.getCompiledPass(run.id));
    const trace = yield* TraceEvents.use((traces) => traces.get(run.id));
    return progressFeed(plan, trace);
  });
}
