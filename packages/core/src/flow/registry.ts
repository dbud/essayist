import { type Effect, Schema } from "effect";

import type { Artifact, FlowNodeOf, FlowTypes, NodeContext, StepTypes } from "./types.ts";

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

/** Settings are checked before expanding. */
export interface RecipeDef<T extends FlowTypes, P = unknown, C = unknown> {
  readonly settings: Schema.Codec<P, Schema.Json>;
  /** Returns the unit's nodes and its terminal, the node that holds the unit's result. Any later
   * unit that takes this unit as an input depends on the terminal. In `unit.inputs`, each input
   * unit is already replaced by its terminal. */
  expand(unit: UnitOf<P>, context: C): { nodes: FlowNodeOf<T>[]; terminal: string };
}

export interface UnitOf<P> {
  readonly id: string;
  readonly inputs: readonly string[];
  readonly settings: P;
}

export function recipe<T extends FlowTypes, C>() {
  return <P>(def: RecipeDef<T, P, C>): RecipeDef<T, P, C> => def;
}

export type ArtifactDefs = Record<string, ArtifactDef<any>>;
type StepDefs = Record<string, StepDef<any, any, any>>;
export type RecipeDefs = Record<string, RecipeDef<any, any, any>>;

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

export class Registry<A extends ArtifactDefs, S extends StepDefs, E, M extends RecipeDefs = {}> {
  readonly artifacts: A;
  readonly steps: S;
  readonly recipes: M;
  readonly event: Schema.Codec<E, Schema.Json>;
  /** A union tagged by `type`. */
  readonly Artifact: Schema.Codec<Artifact<RegistryTypes<A, S, E>>, Schema.Json>;

  constructor({
    artifacts,
    steps,
    event,
    recipes,
  }: {
    artifacts: A;
    steps: S;
    event: Schema.Codec<E, Schema.Json>;
    recipes: M;
  }) {
    this.artifacts = artifacts;
    this.steps = steps;
    this.event = event;
    this.recipes = recipes;
    this.Artifact = Schema.Union(
      Object.entries(artifacts).map(([type, { schema }]) =>
        Schema.Struct({ type: Schema.Literal(type), data: schema, producedBy: Schema.String }),
      ),
    );
  }

  /** Throws if a name is already registered. */
  extend<X extends ArtifactDefs = {}, Y extends StepDefs = {}, Z extends RecipeDefs = {}>({
    artifacts = {} as X,
    steps = {} as Y,
    recipes = {} as Z,
  }: {
    artifacts?: X;
    steps?: Y;
    recipes?: Z;
  }): Registry<A & X, S & Y, E, M & Z> {
    const taken = (names: object, added: object) =>
      Object.keys(added).filter((name) => Object.hasOwn(names, name));
    const clashes = [
      ...taken(this.artifacts, artifacts),
      ...taken(this.steps, steps),
      ...taken(this.recipes, recipes),
    ];
    if (clashes.length > 0) {
      throw new Error(`already registered: ${clashes.join(", ")}`);
    }
    return new Registry({
      artifacts: { ...this.artifacts, ...artifacts },
      steps: { ...this.steps, ...steps },
      event: this.event,
      recipes: { ...this.recipes, ...recipes },
    });
  }
}

/** Without an event schema, steps emit no custom events. */
export function defineRegistry<
  A extends ArtifactDefs,
  S extends StepDefs,
  E = never,
  M extends RecipeDefs = {},
>({
  artifacts,
  steps,
  event = Schema.Never,
  recipes = {} as M,
}: {
  artifacts: A;
  steps: S;
  event?: Schema.Codec<E, Schema.Json>;
  recipes?: M;
}): Registry<A, S, E, M> {
  return new Registry({ artifacts, steps, event, recipes });
}

export type TypesOf<G extends Registry<any, any, any, any>> =
  G extends Registry<infer A, infer S, infer E, any> ? RegistryTypes<A, S, E> : never;

export type ServicesOf<G extends Registry<any, any, any, any>> =
  G extends Registry<any, infer S, any, any> ? StepServices<S[keyof S]> : never;
