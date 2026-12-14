import { Result, Schema } from "effect";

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
  /** Inputs output by the dependency `nodeId`. */
  from(nodeId: string): readonly Artifact[];
  of<D>(artifactType: ArtifactType<D>): Result.Result<D[], InputError>;
  /** Fails on none or several. */
  one<D>(artifactType: ArtifactType<D>): Result.Result<D, InputError | InputCountError>;
}

export function inputsOf(artifacts: readonly Artifact[]): Inputs {
  const from = (nodeId: string) => artifacts.filter((artifact) => artifact.producedBy === nodeId);
  const of = <D>({ type, schema }: ArtifactType<D>) =>
    Result.all(
      artifacts
        .filter((artifact) => artifact.type === type)
        .map(({ data, producedBy }) =>
          Schema.decodeUnknownResult(schema)(data).pipe(
            Result.mapError((cause) => new InputError({ type, producedBy, cause })),
          ),
        ),
    );
  const one = <D>(artifactType: ArtifactType<D>) =>
    Result.flatMap(of(artifactType), (data) =>
      data.length === 1
        ? Result.succeed(data[0])
        : Result.fail(new InputCountError({ type: artifactType.type, count: data.length })),
    );
  return { all: artifacts, from, of, one };
}
