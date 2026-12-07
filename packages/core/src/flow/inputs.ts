import { Effect, Schema } from "effect";

import type { Artifact, ArtifactType } from "./artifact.ts";

export class InputError extends Schema.TaggedError<InputError>()("InputError", {
  type: Schema.String,
  reason: Schema.String,
}) {
  override get message() {
    return `input "${this.type}": ${this.reason}`;
  }
}

/** In `dependsOn` order. */
export interface Inputs {
  readonly all: readonly Artifact[];
  of<D>(artifactType: ArtifactType<D>): Effect.Effect<D[], InputError>;
  /** Fails on none or several. */
  one<D>(artifactType: ArtifactType<D>): Effect.Effect<D, InputError>;
}

export function inputsOf(artifacts: readonly Artifact[]): Inputs {
  const of = <D>({ type, schema }: ArtifactType<D>) =>
    Effect.forEach(
      artifacts.filter((artifact) => artifact.type === type),
      ({ data, producedBy }) =>
        Schema.decodeUnknownEffect(schema)(data).pipe(
          Effect.mapError(
            (error) => new InputError({ type, reason: `from "${producedBy}": ${error.message}` }),
          ),
        ),
    );
  const one = <D>(artifactType: ArtifactType<D>) =>
    Effect.flatMap(of(artifactType), (data) =>
      data.length === 1
        ? Effect.succeed(data[0])
        : Effect.fail(
            new InputError({ type: artifactType.type, reason: `expected 1, got ${data.length}` }),
          ),
    );
  return { all: artifacts, of, one };
}
