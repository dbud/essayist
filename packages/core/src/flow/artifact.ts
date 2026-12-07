import { Effect, JsonSchema, Schema, SchemaRepresentation } from "effect";

export const EncodedArtifact = Schema.Struct({
  type: Schema.String,
  data: Schema.Json,
  producedBy: Schema.String,
});
export type EncodedArtifact = typeof EncodedArtifact.Type;

export interface ArtifactDef<D = unknown> {
  readonly schema: Schema.Codec<D, Schema.Json>;
}

export function artifactType<C extends Schema.Codec<unknown, Schema.Json>>(
  schema: C,
): ArtifactDef<C["Type"]> {
  return { schema };
}

/** `schema` is JSON Schema draft 2020-12. Fails if Effect can't translate it. */
export function artifactTypeFromJsonSchema(
  schema: JsonSchema.JsonSchema,
): Effect.Effect<ArtifactDef, Error> {
  return Effect.try({
    try: () => {
      const document = JsonSchema.fromSchemaDraft2020_12(schema);
      // A schema translated from JSON Schema decodes JSON, so its encoded side is JSON.
      const translated = SchemaRepresentation.fromJsonSchemaDocument(document) as Schema.Codec<
        unknown,
        Schema.Json
      >;
      return { schema: translated };
    },
    catch: (cause) => (cause instanceof Error ? cause : new Error(String(cause))),
  });
}
