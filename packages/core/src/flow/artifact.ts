import { Effect, JsonSchema, Schema, SchemaRepresentation } from "effect";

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

export function artifactType<D>(
  type: string,
  schema: Schema.Codec<D, Schema.Json>,
): ArtifactType<D> {
  return { type, schema };
}

/** `schema` is JSON Schema draft 2020-12. */
export function artifactTypeFromJsonSchema(
  type: string,
  schema: JsonSchema.JsonSchema,
): Effect.Effect<ArtifactType, Error> {
  return Effect.try({
    try: () => {
      const document = JsonSchema.fromSchemaDraft2020_12(schema);
      // Effect types the result as any schema. A translated JSON Schema decodes JSON and needs no
      // services, so it is a JSON codec.
      const translated = SchemaRepresentation.fromJsonSchemaDocument(document) as Schema.Codec<
        unknown,
        Schema.Json
      >;
      return artifactType(type, translated);
    },
    catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
  });
}
