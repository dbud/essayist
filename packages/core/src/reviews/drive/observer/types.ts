import type { Effect } from "effect";

import type { TraceEvent } from "#/reviews/trace/types.ts";
import type { ReviewRun } from "#/reviews/types.ts";

export interface ReviewObserver {
  onTrace(event: TraceEvent): Effect.Effect<void>;
  onSettled(run: ReviewRun): Effect.Effect<void>;
}
