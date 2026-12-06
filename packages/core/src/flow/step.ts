import type { Effect, Schema } from "effect";

import type { Artifact, NodeContext, StepTypes } from "./types.ts";

/** The payload is data, so a graph can be checked before it runs and stored as JSON. */
export interface StepDef<T extends StepTypes, P = unknown, R = never> {
  readonly payload: Schema.Codec<P, Schema.Json>;
  execute(payload: P, ctx: NodeContext<T, P>): Effect.Effect<Artifact<T>[], Error, R>;
}

/** Curried: the vocabulary is given explicitly, and the payload and service types are inferred.
 * Usage: `step<T>()({ payload, execute })`. */
export function step<T extends StepTypes>() {
  return <P, R = never>(def: StepDef<T, P, R>): StepDef<T, P, R> => def;
}
