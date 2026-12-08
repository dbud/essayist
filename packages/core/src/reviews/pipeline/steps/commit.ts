import { Schema } from "effect";

import { ReviewPin } from "./source.ts";

export const CommitConfig = Schema.Struct({
  output: Schema.String,
  pin: ReviewPin,
  /** Extra fields of the step; its output type decodes them. */
  fields: Schema.JsonObject,
});
export type CommitConfig = typeof CommitConfig.Type;
