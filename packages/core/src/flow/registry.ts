import { type Effect, Schema } from "effect";

import type { Artifact, FlowTypes, NodeContext, StepTypes } from "./types.ts";

export interface ArtifactDef<D = unknown> {
  readonly schema: Schema.Codec<D, Schema.Json>;
  render?(data: D): string;
}

export function artifactType<C extends Schema.Codec<unknown, Schema.Json>>(
  schema: C,
  render?: (data: C["Type"]) => string,
): ArtifactDef<C["Type"]> {
  return { schema, render };
}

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

export type ArtifactDefs = Record<string, ArtifactDef<any>>;
type StepDefs = Record<string, StepDef<any, any, any>>;

type DataOf<F extends ArtifactDef<any>> = F extends ArtifactDef<infer D> ? D : never;
type PayloadOf<F extends StepDef<any, any, any>> = F extends StepDef<any, infer P, any> ? P : never;
type StepServices<F extends StepDef<any, any, any>> =
  F extends StepDef<any, any, infer R> ? R : never;

export type ArtifactsOf<A extends ArtifactDefs> = { [K in keyof A & string]: DataOf<A[K]> };

export interface RegistryTypes<A extends ArtifactDefs, S extends StepDefs, E> extends FlowTypes {
  artifacts: ArtifactsOf<A>;
  nodes: { [K in keyof S & string]: PayloadOf<S[K]> };
  events: E;
}

export class Registry<A extends ArtifactDefs, S extends StepDefs, E> {
  readonly artifacts: A;
  readonly steps: S;
  readonly event: Schema.Codec<E, Schema.Json>;
  /** A union tagged by `type`. */
  readonly Artifact: Schema.Codec<Artifact<RegistryTypes<A, S, E>>, Schema.Json>;

  constructor({
    artifacts,
    steps,
    event,
  }: {
    artifacts: A;
    steps: S;
    event: Schema.Codec<E, Schema.Json>;
  }) {
    this.artifacts = artifacts;
    this.steps = steps;
    this.event = event;
    this.Artifact = Schema.Union(
      Object.entries(artifacts).map(([type, { schema }]) =>
        Schema.Struct({ type: Schema.Literal(type), data: schema, producedBy: Schema.String }),
      ),
    );
  }

  /** Throws if a name is already registered. */
  extend<X extends ArtifactDefs = {}, Y extends StepDefs = {}>({
    artifacts = {} as X,
    steps = {} as Y,
  }: {
    artifacts?: X;
    steps?: Y;
  }): Registry<A & X, S & Y, E> {
    const taken = (names: object, added: object = {}) =>
      Object.keys(added).filter((name) => Object.hasOwn(names, name));
    const clashes = [...taken(this.artifacts, artifacts), ...taken(this.steps, steps)];
    if (clashes.length > 0) {
      throw new Error(`already registered: ${clashes.join(", ")}`);
    }
    return new Registry({
      artifacts: { ...this.artifacts, ...artifacts },
      steps: { ...this.steps, ...steps },
      event: this.event,
    });
  }
}

/** Without an event schema, steps emit no custom events. */
export function defineRegistry<A extends ArtifactDefs, S extends StepDefs, E = never>({
  artifacts,
  steps,
  event = Schema.Never,
}: {
  artifacts: A;
  steps: S;
  event?: Schema.Codec<E, Schema.Json>;
}): Registry<A, S, E> {
  return new Registry({ artifacts, steps, event });
}

export type TypesOf<G extends Registry<any, any, any>> =
  G extends Registry<infer A, infer S, infer E> ? RegistryTypes<A, S, E> : never;

export type ServicesOf<G extends Registry<any, any, any>> =
  G extends Registry<any, infer S, any> ? StepServices<S[keyof S]> : never;
