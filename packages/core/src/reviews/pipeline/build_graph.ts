import { Effect } from "effect";

import type { ResolvedReviewPass, ResolvedReviewUnit } from "#/config/types.ts";
import { type BuiltGraph, buildGraph, type UnitSpec } from "#/flow/graph.ts";
import type { FlowGraphError } from "#/flow/types.ts";
import { reviewRegistry, type ReviewTypes } from "#/reviews/pipeline/graph.ts";
import type { ReviewPin } from "#/reviews/pipeline/steps/source.ts";
import type { ReviewPlan } from "#/reviews/progress.ts";

const CONTENT = "content";

/** A preview graph has no run, so its pin is empty. */
const INERT_PIN: ReviewPin = { runId: "", fileId: "", versionId: "" };

export function buildReviewGraph(
  pass: ResolvedReviewPass,
  pin: ReviewPin = INERT_PIN,
): Effect.Effect<BuiltGraph<ReviewTypes>, FlowGraphError> {
  return buildGraph(reviewRegistry.recipes, pass.units.map(unitSpec), { pin, source: CONTENT }, [
    { id: CONTENT, kind: "source", dependsOn: [], payload: pin },
  ]);
}

/** The units of a pass with the graph nodes each one runs, in unit order. */
export function reviewPlan(pass: ResolvedReviewPass): Effect.Effect<ReviewPlan, FlowGraphError> {
  return Effect.map(buildReviewGraph(pass), (built) => built.units);
}

function unitSpec(unit: ResolvedReviewUnit): UnitSpec {
  const { id, inputs, attempt } = unit;
  if (attempt) return { id, inputs, recipe: "marks", settings: { unit, attempt } };
  const step = unit.summary ? "synthesize" : "analyze";
  return { id, inputs, recipe: "call", settings: { step, unit } };
}
