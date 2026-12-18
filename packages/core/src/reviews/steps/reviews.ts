import { Effect, Option, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { Marks } from "#/marks/service.ts";
import { PlacedMark, placedMark } from "#/reviews/outputs/marks.ts";
import { ReviewRuns } from "#/reviews/service.ts";
import { ReviewRunStatus } from "#/reviews/types.ts";
import { IndexedText } from "#/text/indexed.ts";

import { refInput } from "./input.ts";

/** A run given to another run has not completed, so there is no review to read. */
export class ReviewIncompleteError extends Schema.TaggedError<ReviewIncompleteError>()(
  "ReviewIncompleteError",
  { runId: Schema.String, status: ReviewRunStatus },
) {
  override get message() {
    return `Run ${this.runId} is ${this.status}, not completed`;
  }
}

export const Review = Schema.Struct({
  result: Schema.NullOr(Schema.Json),
  marks: Schema.Array(PlacedMark),
});

/** Completed runs given to the run: the result of each run, and its marks in the order of the
 * text. An incomplete run fails the step. */
export const reviewsInput = refInput({
  kind: "reviews",
  ref: Schema.String,
  item: Review,
  read: Effect.fn("readReview")(function* (runId) {
    const run = yield* ReviewRuns.use((runs) => runs.getRun(runId));
    if (run.status !== "completed") {
      return yield* Effect.fail(new ReviewIncompleteError({ runId, status: run.status }));
    }
    const { content } = yield* Files.use((files) => files.read(run.fileId, run.versionId));
    const marks = yield* Marks.use((store) => store.listMarks(runId));
    const text = new IndexedText(content);
    return {
      result: run.result.pipe(
        Option.map(({ data }) => data),
        Option.getOrNull,
      ),
      marks: marks.map((mark) => placedMark(mark, text)),
    };
  }),
});
