import { Effect } from "effect";

import type { ReviewConfig } from "#/config/service.ts";
import type { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { reviewPlan } from "./pipeline/build_graph.ts";
import { resolveReviewPassById } from "./pipeline/resolve.ts";
import { type ProgressFeed, progressFeed, type ReviewPlan } from "./progress.ts";
import { TraceEvents } from "./trace/service.ts";
import type { ReviewRun } from "./types.ts";

/**
 * The progress feed of a run, from its own pass and its stored trace. A pass that is gone or no
 * longer resolves leaves the plan empty; placed marks still count.
 */
export function loadProgressFeed(
  run: Pick<ReviewRun, "id" | "reviewPassId">,
): Effect.Effect<ProgressFeed, never, ReviewConfig | TraceEvents | WorkspaceId> {
  return Effect.gen(function* () {
    const pass = yield* resolveReviewPassById(run.reviewPassId).pipe(
      Effect.catchTags({
        ConfigMissingError: () => Effect.succeed(undefined),
        ConfigInvalidError: () => Effect.succeed(undefined),
      }),
    );
    // A pass that no longer builds shows no plan rather than failing the feed.
    const plan: ReviewPlan =
      pass === undefined
        ? new Map()
        : yield* reviewPlan(pass).pipe(
            Effect.catchTag("FlowGraphError", () => Effect.succeed(new Map())),
          );
    const trace = yield* TraceEvents.use((traces) => traces.get(run.id));
    return progressFeed(plan, trace);
  });
}
