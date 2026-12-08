import { Effect, Schema } from "effect";

import { step } from "./step.ts";

export const ForwardConfig = Schema.Struct({ types: Schema.Array(Schema.String) });
export type ForwardConfig = typeof ForwardConfig.Type;

/** Passes on its inputs of `types`. */
export const forwardStep = step()({
  config: ForwardConfig,
  run: ({ types }, { inputs }) =>
    Effect.succeed(inputs.all.filter((input) => types.includes(input.type))),
});
