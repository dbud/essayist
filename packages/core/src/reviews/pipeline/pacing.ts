import { Context } from "effect";

/** Timing of the run drivers. Keep `heartbeatMs` < `staleMs` < `retryMs`. */
export class ReviewPacing extends Context.Service<
  ReviewPacing,
  {
    readonly heartbeatMs: number;
    /** Milliseconds after the last heartbeat before another driver may claim the run. */
    readonly staleMs: number;
    readonly retryMs: number;
  }
>()("@essayist/core/reviews/ReviewPacing") {}

export const DEFAULT_REVIEW_PACING: typeof ReviewPacing.Service = {
  heartbeatMs: 30_000,
  staleMs: 75_000,
  retryMs: 90_000,
};
