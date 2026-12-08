import { Effect, Schema } from "effect";

import { asMessage } from "#/errors.ts";

import type { Artifact, ArtifactType } from "./artifact.ts";

export class InputError extends Schema.TaggedError<InputError>()("InputError", {
  type: Schema.String,
  producedBy: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `input "${this.type}" from "${this.producedBy}": ${asMessage(this.cause)}`;
  }
}

export class InputCountError extends Schema.TaggedError<InputCountError>()("InputCountError", {
  type: Schema.String,
  count: Schema.Number,
}) {
  override get message() {
    return `input "${this.type}": expected 1, got ${this.count}`;
  }
}

/** In `dependsOn` order. */
export interface Inputs {
  readonly all: readonly Artifact[];
  of<D>(artifactType: ArtifactType<D>): Effect.Effect<D[], InputError>;
  /** Fails on none or several. */
  one<D>(artifactType: ArtifactType<D>): Effect.Effect<D, InputError | InputCountError>;
}

export function inputsOf(artifacts: readonly Artifact[]): Inputs {
  const of = <D>({ type, schema }: ArtifactType<D>) =>
    Effect.forEach(
      artifacts.filter((artifact) => artifact.type === type),
      ({ data, producedBy }) =>
        Schema.decodeUnknownEffect(schema)(data).pipe(
          Effect.mapError((cause) => new InputError({ type, producedBy, cause })),
        ),
    );
  const one = <D>(artifactType: ArtifactType<D>) =>
    Effect.flatMap(of(artifactType), (data) =>
      data.length === 1
        ? Effect.succeed(data[0])
        : Effect.fail(new InputCountError({ type: artifactType.type, count: data.length })),
    );
  return { all: artifacts, of, one };
}
