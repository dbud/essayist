import { Schema } from "effect";

import { ReviewPin } from "./source.ts";

/** Config of a commit node, with the extra fields of its step decoded by `fields`. */
export function commitConfig<F extends Schema.Top>(fields: F) {
  return Schema.Struct({ pin: ReviewPin, fields });
}

export const CommitConfig = commitConfig(Schema.JsonObject);
export type CommitConfig = typeof CommitConfig.Type;
