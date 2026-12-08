import { Schema } from "effect";

import { toJsonSchema } from "#/json_schema.ts";
import type { PassDocument } from "#/reviews/pass/document.ts";
import type { Bindings } from "#/reviews/pipeline/bindings.ts";

export interface OutputType<F = unknown> {
  /** Schema of the model output. */
  readonly schema: Schema.Codec<unknown, Schema.Json>;
  /** The same schema as JSON Schema, for node configs. */
  readonly jsonSchema: Schema.JsonObject;
  /** Schema of the extra step fields. */
  readonly fields: Schema.Codec<F, Schema.Json>;
  /** Problems with the fields, given the pass. */
  check?(fields: F, pass: PassDocument): readonly string[];
  /** Bindings of the type for the templates of its steps. */
  bindings?(fields: F, pass: PassDocument): Bindings;
  /** A commit node of kind `<type>.commit` after the model call. It writes the accepted items as
   * `<type>` and the rejected ones as `<type>.rejected`, which go to repair rounds. */
  readonly commits?: boolean;
}

export function outputType<F>(type: Omit<OutputType<F>, "jsonSchema">): OutputType<F> {
  return { ...type, jsonSchema: toJsonSchema(type.schema) };
}

export const NoFields = Schema.Struct({});
