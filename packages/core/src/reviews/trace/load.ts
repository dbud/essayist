import { Effect } from "effect";

import { ReviewRuns } from "#/reviews/service.ts";
import type { ReviewRun } from "#/reviews/types.ts";

import { TraceEvents } from "./service.ts";

/** The stored trace of a run with the plan compiled when it started. */
export const loadTrace = Effect.fn("loadTrace")(function* (run: Pick<ReviewRun, "id">) {
  const { plan } = yield* ReviewRuns.use((runs) => runs.getCompiledPass(run.id));
  const trace = yield* TraceEvents.use((traces) => traces.get(run.id));
  return { plan, trace };
});
