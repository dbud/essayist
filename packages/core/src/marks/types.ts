import { Schema } from "effect";
import { Model } from "effect/schema";

import { Anchor } from "#/text/anchor.ts";

/**
 * A review comment of a run, on an anchor in the version under review. A mark is written once and
 * never changes; the editor resolves its anchor again in the text after each edit.
 */
export class Mark extends Model.Class<Mark>("Mark")({
  id: Model.GeneratedByApp(Schema.String),
  runId: Schema.String,
  label: Schema.String,
  comment: Schema.String,
  createdAt: Model.DateTimeInsert,
  ...Anchor.fields,
}) {}
