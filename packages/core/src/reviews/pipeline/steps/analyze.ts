import { Effect } from "effect";

import { ResolvedReviewUnit } from "#/config/types.ts";
import { step } from "#/flow/registry.ts";
import { callStructured } from "#/reviews/pipeline/call.ts";
import { AnalysisSchema, type ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";

import { composeCallInput } from "./input.ts";

export const analyzeStep = step<ReviewStepTypes>()({
  payload: ResolvedReviewUnit,
  execute: ({ prompts, pool }, { inputs, artifact, emit }) =>
    Effect.gen(function* () {
      const result = yield* callStructured({
        onEvent: emit,
        input: composeCallInput(prompts, inputs),
        models: pool.models,
        schema: AnalysisSchema,
        includeExample: true,
      });
      return [artifact("analysis", result)];
    }),
});
