import { forwardStep } from "#/flow/forward.ts";
import type { ServicesOf } from "#/flow/step.ts";
import { MARKS_COMMIT, marksCommitStep } from "#/reviews/outputs/marks.ts";

import { attachmentsStep } from "./steps/attachments.ts";
import { briefStep } from "./steps/brief.ts";
import { callStep } from "./steps/call.ts";
import { reviewsStep } from "./steps/reviews.ts";
import { sourceStep } from "./steps/source.ts";

export const reviewSteps = {
  source: sourceStep,
  brief: briefStep,
  attachments: attachmentsStep,
  reviews: reviewsStep,
  call: callStep,
  forward: forwardStep,
  [MARKS_COMMIT]: marksCommitStep,
};

export type ReviewStepKind = keyof typeof reviewSteps;

export type ReviewServices = ServicesOf<typeof reviewSteps>;
