import { forwardStep } from "#/flow/forward.ts";
import type { ServicesOf } from "#/flow/step.ts";
import type { builtInOutputs } from "#/reviews/outputs/builtins.ts";
import type { Commit } from "#/reviews/outputs/commit.ts";
import { marksCommit } from "#/reviews/outputs/marks.ts";

import { attachmentsStep } from "./steps/attachments.ts";
import { briefStep } from "./steps/brief.ts";
import { callStep } from "./steps/call.ts";
import { essayStep } from "./steps/essay.ts";
import { reviewsStep } from "./steps/reviews.ts";

/** The commits of the built-in output types. */
type BuiltInCommit = {
  [K in keyof typeof builtInOutputs]: (typeof builtInOutputs)[K] extends {
    readonly commit: infer C extends Commit;
  }
    ? C
    : never;
}[keyof typeof builtInOutputs];

/** The step of each commit, under its kind. */
type CommitSteps = { readonly [C in BuiltInCommit as C["kind"]]: C["step"] };

/** Has the step of every commit of a built-in output type, under the kind of the commit. */
export const reviewSteps = {
  essay: essayStep,
  brief: briefStep,
  attachments: attachmentsStep,
  reviews: reviewsStep,
  call: callStep,
  forward: forwardStep,
  [marksCommit.kind]: marksCommit.step,
} satisfies Readonly<Record<string, unknown>> & CommitSteps;

export type ReviewStepKind = keyof typeof reviewSteps;

/** The decoded config of the step of `K`. */
export type ReviewStepConfig<K extends ReviewStepKind> = (typeof reviewSteps)[K]["config"]["Type"];

export type ReviewServices = ServicesOf<typeof reviewSteps>;
