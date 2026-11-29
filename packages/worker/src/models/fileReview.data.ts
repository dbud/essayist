import { Schema } from "effect";

import { MarksData } from "./marks.data.ts";

export const FileReviewData = Schema.NullOr(
  Schema.Struct({
    runId: Schema.String,
    versionId: Schema.String,
    content: Schema.String,
    marks: MarksData,
  }),
);

export type FileReviewData = typeof FileReviewData.Encoded;
