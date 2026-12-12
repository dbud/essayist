import { ReviewRun } from "@essayist/core";
import { Schema } from "effect";

export type ReviewRunData = typeof ReviewRun.json.Encoded;

export const ReviewRunsData = Schema.Array(ReviewRun.json);
export type ReviewRunsData = typeof ReviewRunsData.Encoded;

/** How many runs a cleanup deleted, with their traces and marks. */
export const CleanupData = Schema.Struct({ runs: Schema.Number });
export type CleanupData = typeof CleanupData.Encoded;
