import { Effect } from "effect";

import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { type ProgressFeed, progressFeed } from "./progress.ts";
import type { ReviewRunMissingError, ReviewRuns } from "./service.ts";
import { loadTrace } from "./trace/load.ts";
import type { TraceEvents } from "./trace/service.ts";
import type { ReviewRun } from "./types.ts";

/** The progress feed of a run, from the pass compiled when it started and its stored trace. */
export function loadProgressFeed(
  run: Pick<ReviewRun, "id">,
): Effect.Effect<ProgressFeed, ReviewRunMissingError, ReviewRuns | TraceEvents | WorkspaceId> {
  return Effect.map(loadTrace(run), ({ compiled, trace }) => progressFeed(compiled, trace));
}
