import { Effect, Schema } from "effect";

import { step } from "./step.ts";

/** Passes on its inputs of `types`, which keep their original producer. */
export const forwardStep = step()({
  config: Schema.Struct({ types: Schema.Array(Schema.String) }),
  run: ({ types }, { inputs }) =>
    Effect.succeed(inputs.all.filter((input) => types.includes(input.type))),
});
