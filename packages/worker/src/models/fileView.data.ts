import { Schema } from "effect";

import { FileContentData } from "./fileContent.data.ts";
import { FileReviewData } from "./fileReview.data.ts";
import { FileVersionsData } from "./fileVersions.data.ts";

export const FileViewData = Schema.Struct({
  content: FileContentData,
  versions: FileVersionsData,
  review: FileReviewData,
});

export type FileViewData = typeof FileViewData.Encoded;
