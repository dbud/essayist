import { Schema } from "effect";

import { outputType } from "./types.ts";

export const textOutput = outputType()({ schema: Schema.Struct({ text: Schema.String }) });
