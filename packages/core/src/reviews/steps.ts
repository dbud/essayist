import { forwardStep } from "#/flow/forward.ts";
import type { ServicesOf } from "#/flow/step.ts";

import type { builtInOutputs } from "./outputs/builtins.ts";
import type { Commit } from "./outputs/commit.ts";
import { marksCommit } from "./outputs/marks.ts";
import { attachmentsInput } from "./steps/attachments.ts";
import { briefInput } from "./steps/brief.ts";
import { callStep } from "./steps/call.ts";
import { essayInput } from "./steps/essay.ts";
import { reviewsInput } from "./steps/reviews.ts";

/** Inputs of a run reading the version under review. */
export const subjectInputs = [essayInput, briefInput] as const;

/** Inputs of a run reading the refs given to it. */
export const refInputs = [attachmentsInput, reviewsInput] as const;

/** The inputs of a run. The kind of each is also its name in templates. */
export const runInputs = [...subjectInputs, ...refInputs] as const;

/** Values for the ref inputs of a run: the refs of each, in order. */
export type RunInputValues = {
  readonly [I in (typeof refInputs)[number] as I["kind"]]?: I["step"]["config"]["Type"];
};

/** The step of each input, under its kind. */
type InputSteps = { readonly [I in (typeof runInputs)[number] as I["kind"]]: I["step"] };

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

/** Has the step of every input and of every commit of a built-in output type, each under its
 * kind. */
export const reviewSteps = {
  [essayInput.kind]: essayInput.step,
  [briefInput.kind]: briefInput.step,
  [attachmentsInput.kind]: attachmentsInput.step,
  [reviewsInput.kind]: reviewsInput.step,
  call: callStep,
  forward: forwardStep,
  [marksCommit.kind]: marksCommit.step,
} satisfies Readonly<Record<string, unknown>> & InputSteps & CommitSteps;

export type ReviewStepKind = keyof typeof reviewSteps;

/** The decoded config of the step of `K`. */
export type ReviewStepConfig<K extends ReviewStepKind> = (typeof reviewSteps)[K]["config"]["Type"];

export type ReviewServices = ServicesOf<typeof reviewSteps>;
