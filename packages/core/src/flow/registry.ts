import { Schema } from "effect";

import type { ArtifactDef, EncodedArtifact } from "./artifact.ts";
import type { RecipeDef } from "./recipe.ts";
import type { StepDef } from "./step.ts";
import type { Artifact, FlowTypes } from "./types.ts";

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
  readonly Artifact: Schema.Codec<Artifact<RegistryTypes<A, S, E>>, EncodedArtifact>;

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
