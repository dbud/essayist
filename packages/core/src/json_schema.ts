import { JsonSchema, Result, Schema, SchemaRepresentation } from "effect";

import { asMessage } from "#/errors.ts";

export class JsonSchemaError extends Schema.TaggedError<JsonSchemaError>()("JsonSchemaError", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason;
  }
}

/** `jsonSchema` is draft 2020-12. Fails on a translation error from Effect. */
export function fromJsonSchema(
  jsonSchema: Schema.JsonObject,
): Result.Result<Schema.Codec<unknown, Schema.Json>, JsonSchemaError> {
  return Result.try({
    try: () => {
      const document = JsonSchema.fromSchemaDraft2020_12(jsonSchema);
      // Effect types the result as any schema. A translated JSON Schema decodes JSON and needs no
      // services, so it is a JSON codec.
      return SchemaRepresentation.fromJsonSchemaDocument(document) as Schema.Codec<
        unknown,
        Schema.Json
      >;
    },
    catch: (cause) => new JsonSchemaError({ reason: asMessage(cause) }),
  });
}

/** Draft 2020-12, with definitions under `$defs`. */
export function toJsonSchema(schema: Schema.Codec<unknown, Schema.Json>): Schema.JsonObject {
  const { schema: root, definitions } = Schema.toJsonSchemaDocument(schema);
  const document = Object.keys(definitions).length > 0 ? { ...root, $defs: definitions } : root;
  return Schema.decodeUnknownSync(Schema.JsonObject)(document);
}
