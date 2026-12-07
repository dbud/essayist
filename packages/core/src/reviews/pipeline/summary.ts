import { Schema } from "effect";

import { artifactType } from "#/flow/artifact.ts";

export const Summary = Schema.Struct({
  summary: Schema.String.annotate({
    description: "Review summary for the writer, grounded in the provided marks.",
  }),
});
export type Summary = typeof Summary.Type;

export const summary = artifactType("summary", Summary);
