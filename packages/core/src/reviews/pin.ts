import { Context } from "effect";

/** The run a graph runs as, and the version of a file it reviews. */
export class ReviewPin extends Context.Service<
  ReviewPin,
  { readonly runId: string; readonly fileId: string; readonly versionId: string }
>()("@essayist/core/reviews/ReviewPin") {}
