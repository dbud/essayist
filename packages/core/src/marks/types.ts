import { Schema } from "effect";
import { Model } from "effect/schema";

/**
 * A review comment on a text span, placed by a review run on the version that run reviews. A mark
 * is written once and never changes; the editor anchors it again onto newer text as it is edited.
 */
export class Mark extends Model.Class<Mark>("Mark")({
  id: Model.GeneratedByApp(Schema.String),
  runId: Schema.String,
  label: Schema.String,
  selectedText: Schema.String,
  beforeContext: Schema.String,
  afterContext: Schema.String,
  comment: Schema.String,
  createdAt: Model.DateTimeInsert,
  offset: Schema.Int,
  length: Schema.Int,
}) {}

/** Where a mark sits in a version: its text, its place, and the words around it. */
export type MarkAnchor = Pick<
  Mark,
  "selectedText" | "beforeContext" | "afterContext" | "offset" | "length"
>;
