import { Schema } from "effect";

import { ResolvedAttempt, ResolvedReviewUnit } from "#/config/types.ts";
import type { ForwardSpec, PassWhenSpec } from "#/flow/forward.ts";
import { recipe } from "#/flow/recipe.ts";
import type { FlowNodeOf } from "#/flow/types.ts";
import type { ReviewTypes } from "#/reviews/pipeline/registry.ts";
import type { MarkContext } from "#/reviews/pipeline/steps/mark.ts";
import { ModelCall } from "#/reviews/pipeline/steps/model.ts";
import type { ReviewPin } from "#/reviews/pipeline/steps/source.ts";

export interface ReviewContext {
  readonly pin: ReviewPin;
  /** The node that produces the essay. */
  readonly source: string;
}

const reviewRecipe = recipe<ReviewTypes, ReviewContext>();

export const callRecipe = reviewRecipe({
  settings: ModelCall,
  expand: ({ id, inputs, settings }, { source }) => ({
    nodes: [{ id, kind: "model.call", dependsOn: [...inputs, source], payload: settings }],
    terminal: id,
  }),
});

/** Repair rounds run only while marks fail to match the text. The collect node re-emits every
 * placed mark. */
export const marksRecipe = reviewRecipe({
  settings: Schema.Struct({ unit: ResolvedReviewUnit, attempt: ResolvedAttempt }),
  expand: ({ id, inputs, settings: { unit, attempt } }, { pin, source }) => {
    const apply: MarkContext = { ...pin, categories: attempt.categories };
    const gate: PassWhenSpec = { types: ["mark.failed"], when: { present: "mark.failed" } };
    const nodes: FlowNodeOf<ReviewTypes>[] = [
      { id: `${id}.propose`, kind: "mark.propose", dependsOn: [...inputs, source], payload: unit },
      { id: `${id}.apply`, kind: "mark.apply", dependsOn: [`${id}.propose`], payload: apply },
    ];
    const applies = [`${id}.apply`];
    let previous = `${id}.apply`;
    for (let round = 1; round <= attempt.repairRounds; round++) {
      const prefix = `${id}.repair${round}`;
      nodes.push(
        { id: `${prefix}.gate`, kind: "mark.repair.gate", dependsOn: [previous], payload: gate },
        {
          id: `${prefix}.propose`,
          kind: "mark.propose.repair",
          dependsOn: [`${prefix}.gate`, source],
          payload: unit,
        },
        {
          id: `${prefix}.apply`,
          kind: "mark.apply",
          dependsOn: [`${prefix}.propose`],
          payload: apply,
        },
      );
      applies.push(`${prefix}.apply`);
      previous = `${prefix}.apply`;
    }
    const collect: ForwardSpec = { types: ["mark.placed"] };
    nodes.push({ id: `${id}.collect`, kind: "mark.collect", dependsOn: applies, payload: collect });
    return { nodes, terminal: `${id}.collect` };
  },
});
