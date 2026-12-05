import { Effect, Schema } from "effect";

import { ResolvedReviewUnit } from "#/config/types.ts";
import { step } from "#/flow/registry.ts";
import { callStructured } from "#/reviews/pipeline/call.ts";
import type { ReviewStepTypes } from "#/reviews/pipeline/vocabulary.ts";

import { composeCallInput } from "./input.ts";

export const StepSummarySchema = Schema.Struct({
  summary: Schema.String.annotate({
    description: "Review summary for the writer, grounded in the provided marks.",
  }),
});

export type StepSummary = Schema.Schema.Type<typeof StepSummarySchema>;

export const synthesizeStep = step<ReviewStepTypes>()({
  payload: ResolvedReviewUnit,
  execute: ({ prompts, pool }, { inputs, artifact, emit }) =>
    Effect.gen(function* () {
      const result = yield* callStructured({
        onEvent: emit,
        input: composeCallInput(prompts, inputs),
        models: pool.models,
        schema: StepSummarySchema,
      });
      return [artifact("summary", result.summary)];
    }),
});
