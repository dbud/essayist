import { Effect, Option, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { artifactType } from "#/flow/artifact.ts";
import { step } from "#/flow/step.ts";
import { Marks } from "#/marks/service.ts";
import { PlacedMark, placedMark } from "#/reviews/outputs/marks.ts";
import { ReviewRuns } from "#/reviews/service.ts";
import { ReviewRunStatus } from "#/reviews/types.ts";

/** A run given to another run has not completed, so there is no review to read. */
export class ReviewIncompleteError extends Schema.TaggedError<ReviewIncompleteError>()(
  "ReviewIncompleteError",
  { runId: Schema.String, status: ReviewRunStatus },
) {
  override get message() {
    return `Run ${this.runId} is ${this.status}, not completed`;
  }
}

export const reviews = artifactType(
  "reviews",
  Schema.Array(
    Schema.Struct({
      result: Schema.NullOr(Schema.Json),
      marks: Schema.Array(PlacedMark),
    }),
  ),
);

/** The reviews of the runs given to the run, in the order given: the result of each run, and its
 * marks in the order of the text. A run that has not completed fails the step. */
export const reviewsStep = step()({
  config: Schema.Struct({ runs: Schema.optionalKey(Schema.Array(Schema.String)) }),
  run: Effect.fn("reviewsStep")(function* ({ runs: runIds = [] }, { artifact }) {
    const runs = yield* ReviewRuns;
    const marks = yield* Marks;
    const files = yield* Files;
    const readReview = Effect.fn("readReview")(function* (runId: string) {
      const run = yield* runs.getRun(runId);
      if (run.status !== "completed") {
        return yield* Effect.fail(new ReviewIncompleteError({ runId, status: run.status }));
      }
      const { content } = yield* files.read(run.fileId, run.versionId);
      return {
        result: run.result.pipe(
          Option.map(({ data }) => data),
          Option.getOrNull,
        ),
        marks: (yield* marks.ofRun(runId)).map((mark) => placedMark(mark, content)),
      };
    });
    return [yield* artifact(reviews, yield* Effect.forEach(runIds, readReview))];
  }),
});
