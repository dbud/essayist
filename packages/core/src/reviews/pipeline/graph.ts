import { forwardStep, passWhenStep } from "#/flow/helpers.ts";
import { defineRegistry, type ServicesOf, type TypesOf } from "#/flow/registry.ts";

import { analyzeStep } from "./steps/analyze.ts";
import { markApplyStep, markProposeStep, markRepairStep } from "./steps/mark.ts";
import { sourceStep } from "./steps/source.ts";
import { synthesizeStep } from "./steps/synthesize.ts";
import { ReviewNodeEvent, reviewArtifacts, type ReviewStepTypes } from "./vocabulary.ts";

export const reviewRegistry = defineRegistry({
  artifacts: reviewArtifacts,
  steps: {
    source: sourceStep,
    analyze: analyzeStep,
    "mark.propose": markProposeStep,
    "mark.propose.repair": markRepairStep,
    "mark.apply": markApplyStep,
    "mark.repair.gate": passWhenStep<ReviewStepTypes>(),
    "mark.collect": forwardStep<ReviewStepTypes>(),
    synthesize: synthesizeStep,
  },
  event: ReviewNodeEvent,
});

export type ReviewTypes = TypesOf<typeof reviewRegistry>;

export type ReviewServices = ServicesOf<typeof reviewRegistry>;
