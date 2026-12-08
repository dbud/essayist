import { Schema } from "effect";

import { ProposedMarks } from "#/reviews/pipeline/steps/mark.ts";
import { Summary } from "#/reviews/pipeline/summary.ts";

import type { PassDocument } from "./document.ts";
import { constant, type Scope } from "./scope.ts";

export interface OutputType<F = unknown> {
  /** Schema of the model output. */
  readonly schema: Schema.Codec<unknown, Schema.Json>;
  /** Schema of the extra step fields. */
  readonly fields: Schema.Codec<F, Schema.Json>;
  /** Problems with the fields, given the pass. */
  check?(fields: F, pass: PassDocument): readonly string[];
  /** Bindings of the type for the templates of its steps. */
  scope?(fields: F, pass: PassDocument): Scope;
  /** Commit node settings; `rounds` is the number of repair rounds for rejections. */
  readonly commit?: { rounds(fields: F): number };
}

function outputType<F>(type: OutputType<F>): OutputType<F> {
  return type;
}

const NoFields = Schema.Struct({});

export const marks = outputType({
  schema: ProposedMarks,
  fields: Schema.Struct({
    labels: Schema.NonEmptyArray(Schema.String),
    repair: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  }),
  check: ({ labels }, pass) => {
    const unknown = labels.filter((label) => !Object.hasOwn(pass.labels ?? {}, label));
    return unknown.length > 0 ? [`unknown labels: ${unknown.join(", ")}`] : [];
  },
  scope: ({ labels }, pass) => ({
    labels: constant(labels.map((label) => `- ${label}: ${pass.labels?.[label] ?? ""}`).join("\n")),
  }),
  commit: { rounds: ({ repair }) => repair ?? 1 },
});

export const summary = outputType({ schema: Summary, fields: NoFields });

export const text = outputType({
  schema: Schema.Struct({ text: Schema.String }),
  fields: NoFields,
});

export const builtInOutputs: Readonly<Record<string, OutputType>> = { marks, summary, text };
