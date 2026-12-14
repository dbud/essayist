import { forwardStep } from "#/flow/forward.ts";
import type { ServicesOf } from "#/flow/step.ts";
import { builtInOutputs } from "#/reviews/outputs/builtins.ts";
import type { OutputType } from "#/reviews/outputs/types.ts";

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
  ...commitSteps(builtInOutputs),
};

export type ReviewStepKind = keyof typeof reviewSteps;

export type ReviewServices = ServicesOf<typeof reviewSteps>;

/** The commit step of each output type that has one, by `<type>.commit`. */
type CommitSteps<O> = {
  readonly [
    K in keyof O & string as O[K] extends { readonly commit: object } ? `${K}.commit` : never
  ]: O[K] extends { readonly commit: infer S } ? S : never;
};

function commitSteps<O extends Readonly<Record<string, OutputType>>>(outputs: O): CommitSteps<O> {
  const entries = Object.entries(outputs).flatMap(([type, { commit }]) =>
    commit === undefined ? [] : [[`${type}.commit`, commit] as const],
  );
  // Object.fromEntries types its result as a plain record; the entries follow CommitSteps<O>.
  return Object.fromEntries(entries) as CommitSteps<O>;
}
