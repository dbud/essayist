import { Effect, Schema } from "effect";

import { asMessage } from "#/errors.ts";

export const Artifact = Schema.Struct({
  type: Schema.String,
  data: Schema.Json,
  /** Set by the runner to the node that output the artifact, a forwarding node included. */
  producedBy: Schema.String,
});
export type Artifact = typeof Artifact.Type;

export interface ArtifactType<D = unknown> {
  readonly type: string;
  readonly schema: Schema.Codec<D, Schema.Json>;
}

export class ArtifactEncodeError extends Schema.TaggedError<ArtifactEncodeError>()(
  "ArtifactEncodeError",
  {
    type: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message() {
    return `artifact "${this.type}": ${asMessage(this.cause)}`;
  }
}

export function encodeArtifact<D>(
  { type, schema }: ArtifactType<D>,
  data: D,
  producedBy: string,
): Effect.Effect<Artifact, ArtifactEncodeError> {
  return Schema.encodeEffect(schema)(data).pipe(
    Effect.map((encoded) => ({ type, data: encoded, producedBy })),
    Effect.mapError((cause) => new ArtifactEncodeError({ type, cause })),
  );
}

export function artifactType<D>(
  type: string,
  schema: Schema.Codec<D, Schema.Json>,
): ArtifactType<D> {
  return { type, schema };
}
