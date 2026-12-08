import { Schema } from "effect";

import { toJsonSchema } from "#/json_schema.ts";
import { type Bindings, constant } from "#/reviews/pipeline/bindings.ts";
import { MarksFields, MarkProposals } from "#/reviews/pipeline/steps/marks.ts";
import { Summary } from "#/reviews/pipeline/summary.ts";

import type { PassDocument } from "./document.ts";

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

function outputType<F>(type: Omit<OutputType<F>, "jsonSchema">): OutputType<F> {
  return { ...type, jsonSchema: toJsonSchema(type.schema) };
}

const NoFields = Schema.Struct({});

export const marks = outputType({
  schema: MarkProposals,
  fields: MarksFields,
  check: ({ labels }, pass) => {
    const unknown = labels.filter((label) => !Object.hasOwn(pass.labels ?? {}, label));
    return unknown.length > 0 ? [`unknown labels: ${unknown.join(", ")}`] : [];
  },
  bindings: ({ labels }, pass) => ({
    labels: constant(labels.map((label) => `- ${label}: ${pass.labels?.[label] ?? ""}`).join("\n")),
  }),
  commits: true,
});

export const summary = outputType({ schema: Summary, fields: NoFields });

export const text = outputType({
  schema: Schema.Struct({ text: Schema.String }),
  fields: NoFields,
});

export const builtInOutputs: Readonly<Record<string, OutputType>> = { marks, summary, text };
