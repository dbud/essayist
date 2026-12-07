import { Effect } from "effect";

import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { type ProgressFeed, progressFeed } from "./progress.ts";
import { TraceEvents } from "./trace/service.ts";
import type { ReviewRun } from "./types.ts";

/** The progress feed of a run, from its plan and its stored trace. */
export function loadProgressFeed(
  run: Pick<ReviewRun, "id">,
): Effect.Effect<ProgressFeed, never, TraceEvents | WorkspaceId> {
  return Effect.gen(function* () {
    const trace = yield* TraceEvents.use((traces) => traces.get(run.id));
    return progressFeed(plan, trace);
  });
}
