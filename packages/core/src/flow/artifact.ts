import { Effect, Schema } from "effect";

export const Artifact = Schema.Struct({
  type: Schema.String,
  data: Schema.Json,
  /** Forwarding keeps the original producer. */
  producedBy: Schema.String,
});
export type Artifact = typeof Artifact.Type;

export interface ArtifactType<D = unknown> {
  readonly type: string;
  readonly schema: Schema.Codec<D, Schema.Json>;
}

export class ArtifactError extends Schema.TaggedError<ArtifactError>()("ArtifactError", {
  type: Schema.String,
  reason: Schema.String,
}) {
  override get message() {
    return `artifact "${this.type}": ${this.reason}`;
  }
}

export function encodeArtifact<D>(
  { type, schema }: ArtifactType<D>,
  data: D,
  producedBy: string,
): Effect.Effect<Artifact, ArtifactError> {
  return Schema.encodeEffect(schema)(data).pipe(
    Effect.map((encoded) => ({ type, data: encoded, producedBy })),
    Effect.mapError((error) => new ArtifactError({ type, reason: error.message })),
  );
}

export function artifactType<D>(
  type: string,
  schema: Schema.Codec<D, Schema.Json>,
): ArtifactType<D> {
  return { type, schema };
}
