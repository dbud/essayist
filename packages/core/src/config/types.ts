import { Schema } from "effect";
import { Model } from "effect/schema";

/** A config item that was looked up, or that a pass names, does not exist. */
export class ConfigMissingError extends Schema.TaggedError<ConfigMissingError>()(
  "ConfigMissingError",
  { what: Schema.String },
) {
  override get message() {
    return `Config missing: ${this.what}`;
  }
}

// categories (mark labels)
/** An allowed mark label. */
export class Category extends Model.Class<Category>("Category")({
  id: Schema.String,
  /** Short label. */
  label: Schema.String,
  description: Model.FieldOption(Schema.String),
  /** Severity hint. */
  severity: Model.FieldOption(Schema.String),
  color: Model.FieldOption(Schema.String),
}) {}

// review passes
export class ReviewPass extends Model.Class<ReviewPass>("ReviewPass")({
  id: Schema.String,
  name: Schema.String,
}) {}

// resolved bundles (computed, not stored)
/** Rendered prompts for a unit: pass system prompt plus unit task. */
export const ResolvedPrompts = Schema.Struct({
  system: Schema.String,
  directive: Schema.String,
  instructions: Schema.String,
  /** The rendered allowed-labels section; empty for non-attempt units. */
  categories: Schema.String,
});
export type ResolvedPrompts = typeof ResolvedPrompts.Type;
