import { forwardStep } from "#/flow/forward.ts";
import type { ServicesOf } from "#/flow/step.ts";

import { markApplyStep } from "./steps/mark.ts";
import { sourceStep } from "./steps/source.ts";

export const reviewSteps = {
  source: sourceStep,
  "mark.apply": markApplyStep,
  "mark.collect": forwardStep,
};

export type ReviewStepKind = keyof typeof reviewSteps;

export type ReviewServices = ServicesOf<typeof reviewSteps>;
