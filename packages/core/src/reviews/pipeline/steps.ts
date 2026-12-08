import { forwardStep } from "#/flow/forward.ts";
import type { ServicesOf } from "#/flow/step.ts";

import { callStep } from "./steps/call.ts";
import { marksCommitStep } from "./steps/marks.ts";
import { sourceStep } from "./steps/source.ts";

export const reviewSteps = {
  source: sourceStep,
  call: callStep,
  "marks.commit": marksCommitStep,
  forward: forwardStep,
};

export type ReviewStepKind = keyof typeof reviewSteps;

export type ReviewServices = ServicesOf<typeof reviewSteps>;
