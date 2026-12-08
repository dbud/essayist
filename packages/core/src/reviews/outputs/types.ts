import { Schema } from "effect";

import type { Step } from "#/flow/step.ts";
import { toJsonSchema } from "#/json_schema.ts";
import type { Bindings } from "#/reviews/pipeline/bindings.ts";

/** Settings of the pass for its output types. */
export interface PassContext {
  /** Descriptions by label. */
  readonly labels: Readonly<Record<string, string>>;
}

export interface OutputType<F = unknown> {
  /** Schema of the model output. */
  readonly schema: Schema.Codec<unknown, Schema.Json>;
  /** The same schema as JSON Schema, for node configs. */
  readonly jsonSchema: Schema.JsonObject;
  /** Step of the commit node after each model call, of kind `<type>.commit`. Its config is the
   * extra fields of the step. It writes the accepted items as `<type>` and the rejected ones as
   * `<type>.rejected`, which go to repair rounds. */
  readonly commit?: Step<F, unknown, unknown>;
  /** Problems with the fields, given the pass. */
  check?(fields: F, pass: PassContext): readonly string[];
  /** Bindings of the type for the templates of its steps. */
  bindings?(fields: F, pass: PassContext): Bindings;
}

/** Curried so the fields type can be given while the exact type of the rest is kept, for the
 * registry to know the services of the commit step. */
export function outputType<F = unknown>() {
  return <const T extends Omit<OutputType<F>, "jsonSchema">>(
    type: T,
  ): T & Pick<OutputType<F>, "jsonSchema"> => ({ ...type, jsonSchema: toJsonSchema(type.schema) });
}

const NoFields = Schema.Struct({});

/** Schema of the extra step fields: the config of the commit step, or none. */
export function fieldsOf(output: OutputType): Schema.Codec<unknown, Schema.Json> {
  return output.commit?.config ?? NoFields;
}
