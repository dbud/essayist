import { Option, Result, Schema } from "effect";

import type { Artifact } from "#/flow/artifact.ts";
import type { Artifacts } from "#/flow/artifacts.ts";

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

/** Nodes of the upstream bindings, in order of first binding. */
export function upstreamNodes(bindings: Bindings): readonly string[] {
  const nodes = Object.values(bindings).flatMap((binding) =>
    binding.kind === "upstream" ? [binding.nodeId] : [],
  );
  return [...new Set(nodes)];
}

export type Lookup = (name: string) => Option.Option<unknown>;

/** Values of `bindings` from the inputs of a node, or the name of a local without items. An
 * upstream binding without artifacts has no value. */
export function resolveBindings(
  bindings: Bindings,
  inputs: Artifacts,
): Result.Result<Lookup, string> {
  const values = new Map<string, unknown>();
  for (const [name, binding] of Object.entries(bindings)) {
    const value = valueOf(binding, inputs);
    const empty = Option.isNone(value) || (Array.isArray(value.value) && value.value.length === 0);
    if (binding.kind === "local" && empty) return Result.fail(name);
    if (Option.isSome(value)) values.set(name, value.value);
  }
  return Result.succeed((name) =>
    values.has(name) ? Option.some(values.get(name)) : Option.none(),
  );
}

function valueOf(binding: Binding, inputs: Artifacts): Option.Option<unknown> {
  switch (binding.kind) {
    case "constant":
      return Option.some(binding.value);
    case "upstream":
      return dataOf(inputs.from(binding.nodeId));
    case "local":
      return dataOf(inputs.all.filter((artifact) => artifact.type === binding.type));
  }
}

/** The data of a single artifact. Several artifacts give a list of their data, flattened when
 * each holds a list. */
export function dataOf(artifacts: readonly Artifact[]): Option.Option<Schema.Json> {
  if (artifacts.length === 0) return Option.none();
  if (artifacts.length === 1) return Option.some(artifacts[0].data);
  const data = artifacts.map((artifact) => artifact.data);
  return Option.some(data.every(Array.isArray) ? data.flat() : data);
}
