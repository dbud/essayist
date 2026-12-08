import { Schema } from "effect";

import { NoFields, outputType } from "./types.ts";

export const textOutput = outputType({
  schema: Schema.Struct({ text: Schema.String }),
  fields: NoFields,
});
