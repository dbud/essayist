import type { Effect, Schema } from "effect";

import type { Artifact, ArtifactEncodeError, ArtifactType } from "./artifact.ts";
import type { Artifacts } from "./artifacts.ts";

export interface StepContext<E> {
  /** The artifacts of the dependencies, in `dependsOn` order. */
  readonly inputs: Artifacts;
  /** Delivered before the `node_end` event of the node. */
  emit(event: E): Effect.Effect<void>;
  /** Checks `data` against the schema, encodes it, and records this node as the producer. */
  artifact<D>(artifactType: ArtifactType<D>, data: D): Effect.Effect<Artifact, ArtifactEncodeError>;
}

/** Returned by a step in place of its artifacts when it has nothing to do. Its dependents still
 * run. */
export interface Skipped {
  readonly _tag: "Skipped";
  readonly reason: string;
}

export function skip(reason: string): Skipped {
  return { _tag: "Skipped", reason };
}

export function isSkipped(output: readonly Artifact[] | Skipped): output is Skipped {
  return "_tag" in output;
}

/** The runner checks the config of each node against `config` before the graph runs, and passes
 * `run` the decoded config. */
export interface Step<C, E = never, R = never> {
  readonly config: Schema.Codec<C, Schema.Json>;
  run(config: C, ctx: StepContext<E>): Effect.Effect<readonly Artifact[] | Skipped, Error, R>;
}

/** Curried so the event type can be given while the config and service types are inferred. */
export function step<E = never>() {
  return <C, R = never>(def: Step<C, E, R>): Step<C, E, R> => def;
}

/** The services the steps of a record read from context. */
export type ServicesOf<S> = {
  [K in keyof S]: S[K] extends Step<infer _C, infer _E, infer R> ? R : never;
}[keyof S];
