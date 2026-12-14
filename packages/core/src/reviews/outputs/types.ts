import { Schema } from "effect";

import { toJsonSchema } from "#/json_schema.ts";
import type { Bindings } from "#/reviews/pass/bindings.ts";

import type { Commit } from "./commit.ts";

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
  /** Without a commit, the model output is the output of the step. */
  readonly commit?: Commit<string, F>;
  /** Problems with the fields, given the pass. */
  check?(fields: F, pass: PassContext): readonly string[];
  /** Bindings of the type for the templates of its steps. */
  bindings?(fields: F, pass: PassContext): Bindings;
}

/** The schema of the model output, or a commit, with the model output as its proposals. */
type OutputTypeInput<F> = Omit<OutputType<F>, "schema" | "jsonSchema" | "commit"> &
  (
    | { readonly schema: Schema.Codec<unknown, Schema.Json>; readonly commit?: never }
    | { readonly commit: Commit<string, F>; readonly schema?: never }
  );

/** Curried so the fields type can be given while the exact type of the rest is kept, for the
 * registry of steps to know the commit of each built-in type. */
export function outputType<F = unknown>() {
  return <const T extends OutputTypeInput<F>>(
    type: T,
  ): Omit<T, "schema"> & Pick<OutputType<F>, "schema" | "jsonSchema"> => {
    const input: OutputTypeInput<F> = type;
    const schema = input.commit === undefined ? input.schema : input.commit.proposed.schema;
    return { ...type, schema, jsonSchema: toJsonSchema(schema) };
  };
}

const NoFields = Schema.Struct({});

/** Schema of the extra step fields: the config of the commit step, or none. */
export function fieldsOf(output: OutputType): Schema.Codec<unknown, Schema.Json> {
  return output.commit?.step.config ?? NoFields;
}
