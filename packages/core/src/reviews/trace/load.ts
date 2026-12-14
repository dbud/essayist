import { Effect } from "effect";

import { ReviewRuns } from "#/reviews/service.ts";
import type { ReviewRun } from "#/reviews/types.ts";

import { TraceEvents } from "./service.ts";

/** The stored trace of a run with the pass compiled when it started. */
export const loadTrace = Effect.fn("loadTrace")(function* (run: Pick<ReviewRun, "id">) {
  const compiled = yield* ReviewRuns.use((runs) => runs.getCompiledPass(run.id));
  const trace = yield* TraceEvents.use((traces) => traces.listEvents(run.id));
  return { compiled, trace };
});
