import { type ArtifactDef } from "#/flow/artifact.ts";
import { forwardStep, passWhenStep } from "#/flow/forward.ts";
import { defineRegistry, type ServicesOf, type TypesOf } from "#/flow/registry.ts";

import { markApplyStep, markProposeStep, markRepairStep } from "./steps/mark.ts";
import { modelCallStep } from "./steps/model.ts";
import { sourceStep } from "./steps/source.ts";
import { ReviewNodeEvent, reviewArtifacts, type ReviewStepTypes } from "./vocabulary.ts";

export const reviewRegistry = defineRegistry({
  artifacts: reviewArtifacts,
  steps: {
    source: sourceStep,
    "model.call": modelCallStep,
    "mark.propose": markProposeStep,
    "mark.propose.repair": markRepairStep,
    "mark.apply": markApplyStep,
    "mark.repair.gate": passWhenStep<ReviewStepTypes>(),
    "mark.collect": forwardStep<ReviewStepTypes>(),
  },
  event: ReviewNodeEvent,
});

export type ReviewTypes = TypesOf<typeof reviewRegistry>;

export type ReviewServices = ServicesOf<typeof reviewRegistry>;

/** Pass types are only known at run time, so the static type stays the review registry's. */
export function registryFor(
  artifacts: Readonly<Record<string, ArtifactDef>>,
): typeof reviewRegistry {
  return reviewRegistry.extend({ artifacts }) as typeof reviewRegistry;
}
