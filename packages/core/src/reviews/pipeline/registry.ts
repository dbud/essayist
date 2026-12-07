import { type ArtifactDef } from "#/flow/artifact.ts";
import { forwardStep } from "#/flow/forward.ts";
import { defineRegistry, type ServicesOf, type TypesOf } from "#/flow/registry.ts";

import { markApplyStep } from "./steps/mark.ts";
import { sourceStep } from "./steps/source.ts";
import { ReviewNodeEvent, reviewArtifacts, type ReviewStepTypes } from "./vocabulary.ts";

export const reviewRegistry = defineRegistry({
  artifacts: reviewArtifacts,
  steps: {
    source: sourceStep,
    "mark.apply": markApplyStep,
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
