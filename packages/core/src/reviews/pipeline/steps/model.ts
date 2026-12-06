import { Effect, Schema } from "effect";

import { ResolvedPrompts } from "#/config/types.ts";
import { step } from "#/flow/step.ts";
import type { ArtifactType } from "#/flow/types.ts";
import { callStructured } from "#/reviews/pipeline/steps/call.ts";
import type { ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";

import { composeCallInput } from "./input.ts";

/** The prompts of a model call, and its models in fallback order. */
export const PromptCall = Schema.Struct({
  prompts: ResolvedPrompts,
  models: Schema.Array(Schema.String),
});
export type PromptCall = typeof PromptCall.Type;

export const ModelCall = Schema.Struct({
  ...PromptCall.fields,
  /** The artifact type the model's output is stored as; its schema shapes the output. */
  output: Schema.String,
  includeExample: Schema.Boolean,
});
export type ModelCall = typeof ModelCall.Type;

export const modelCallStep = step<ReviewStepTypes>()({
  payload: ModelCall,
  execute: ({ prompts, models, output, includeExample }, { inputs, artifact, emit, artifactDef }) =>
    Effect.gen(function* () {
      const def = artifactDef(output);
      if (def === undefined) {
        return yield* Effect.fail(new Error(`unknown artifact type "${output}"`));
      }
      const result = yield* callStructured({
        onEvent: emit,
        input: composeCallInput(prompts, inputs, artifactDef),
        models,
        schema: def.schema,
        includeExample,
      });
      // The output type comes from config, so the type checker can't know it. The runner checks the
      // artifact against the type's schema.
      const type = output as ArtifactType<ReviewStepTypes>;
      return [artifact(type, result as ReviewStepTypes["artifacts"][typeof type])];
    }),
});
