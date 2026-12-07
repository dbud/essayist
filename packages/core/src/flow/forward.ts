import { Effect, Schema } from "effect";

import type { StepDef } from "./step.ts";
import type { Artifact, Artifacts, StepTypes } from "./types.ts";

export const ForwardSpec = Schema.Struct({
  types: Schema.Array(Schema.String),
});
export type ForwardSpec = typeof ForwardSpec.Type;

/** Keeps the original producer of each artifact. */
export function forwardStep<T extends StepTypes>(): StepDef<T, ForwardSpec> {
  return {
    payload: ForwardSpec,
    execute: (spec, { inputs }) => Effect.succeed(picked(inputs, spec.types)),
  };
}

function picked<T extends StepTypes>(
  inputs: Artifacts<T>,
  types: ReadonlyArray<string>,
): Artifact<T>[] {
  return types.flatMap((type) => inputs.all.filter((input) => input.type === type));
}
