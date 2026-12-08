import { Schema } from "effect";

import { toJsonSchema } from "#/json_schema.ts";
import { ProposedMarks } from "#/reviews/pipeline/steps/mark.ts";
import { Summary } from "#/reviews/pipeline/summary.ts";

import type { PassDocument } from "./document.ts";
import { constant, type Scope } from "./scope.ts";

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
  scope?(fields: F, pass: PassDocument): Scope;
  /** Commit node after the model call; its rejections go to repair rounds. */
  readonly commits?: boolean;
}

function outputType<F>(type: Omit<OutputType<F>, "jsonSchema">): OutputType<F> {
  return { ...type, jsonSchema: toJsonSchema(type.schema) };
}

const NoFields = Schema.Struct({});

export const marks = outputType({
  schema: ProposedMarks,
  fields: Schema.Struct({
    labels: Schema.NonEmptyArray(Schema.String),
  }),
  check: ({ labels }, pass) => {
    const unknown = labels.filter((label) => !Object.hasOwn(pass.labels ?? {}, label));
    return unknown.length > 0 ? [`unknown labels: ${unknown.join(", ")}`] : [];
  },
  scope: ({ labels }, pass) => ({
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
