import { Schema } from "effect";

/** Binding of a name in a template. */
export const Binding = Schema.Union([
  /** Artifacts of the node, at render time. */
  Schema.Struct({ kind: Schema.Literal("upstream"), nodeId: Schema.String }),
  /** Data fixed at compile time. */
  Schema.Struct({ kind: Schema.Literal("constant"), value: Schema.Json }),
  /** Inputs of the artifact type, at render time. */
  Schema.Struct({ kind: Schema.Literal("local"), type: Schema.String }),
]);
export type Binding = typeof Binding.Type;

export const Bindings = Schema.Record(Schema.String, Binding);
export type Bindings = typeof Bindings.Type;

export const upstream = (nodeId: string): Binding => ({ kind: "upstream", nodeId });

export const constant = (value: Schema.Json): Binding => ({ kind: "constant", value });

export const local = (type: string): Binding => ({ kind: "local", type });
