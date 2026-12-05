import { Effect, Schema } from "effect";

import type { StepDef } from "./registry.ts";
import type { Artifact, Artifacts, StepTypes } from "./types.ts";

export const ForwardSpec = Schema.Struct({
  types: Schema.Array(Schema.String),
});
export type ForwardSpec = typeof ForwardSpec.Type;

/** Forwards the artifacts of `types` if an input has the type `when.present`, and nothing
 * otherwise. */
export const PassWhenSpec = Schema.Struct({
  types: Schema.Array(Schema.String),
  when: Schema.Struct({ present: Schema.String }),
});
export type PassWhenSpec = typeof PassWhenSpec.Type;

/** Keeps the original producer of each artifact. */
export function forwardStep<T extends StepTypes>(): StepDef<T, ForwardSpec> {
  return {
    payload: ForwardSpec,
    execute: (spec, { inputs }) => Effect.succeed(picked(inputs, spec.types)),
  };
}

export function passWhenStep<T extends StepTypes>(): StepDef<T, PassWhenSpec> {
  return {
    payload: PassWhenSpec,
    execute: (spec, { inputs }) => {
      const present = inputs.all.some((input) => input.type === spec.when.present);
      return Effect.succeed(present ? picked(inputs, spec.types) : []);
    },
  };
}

function picked<T extends StepTypes>(
  inputs: Artifacts<T>,
  types: ReadonlyArray<string>,
): Artifact<T>[] {
  return types.flatMap((type) => inputs.all.filter((input) => input.type === type));
}
