import { Schema } from "effect";

import type { FlowNode } from "#/flow/graph.ts";
import {
  refInputs,
  type ReviewStepConfig,
  type ReviewStepKind,
  reviewSteps,
  type RunInputValues,
  subjectInputs,
} from "#/reviews/steps.ts";
import type { CallConfig } from "#/reviews/steps/call.ts";
import type { CompiledPass } from "#/reviews/types.ts";

import { upstreamNodes } from "./bindings.ts";
import type { CheckedPass, CheckedStep } from "./check.ts";
import type { PassDocument } from "./document.ts";

/**
 * The last node of every step has the id of the step, so a reference to a step depends on it. A run
 * input gets a node only when a step refers to it. The config of a ref input is its list of refs
 * from `inputs`, empty by default.
 */
export function compilePass(
  { document, steps }: CheckedPass,
  inputs: RunInputValues = {},
): CompiledPass {
  const referenced = new Set(
    steps.flatMap(({ bindings, repair }) => [
      ...upstreamNodes(bindings),
      ...upstreamNodes(repair?.bindings ?? {}),
    ]),
  );
  const used = <I extends { readonly kind: string }>(all: readonly I[]) =>
    all.filter(({ kind }) => referenced.has(kind));
  const nodes: FlowNode[] = [
    ...used(subjectInputs).map(({ kind }) => node({ id: kind, kind, dependsOn: [], config: {} })),
    ...used(refInputs).map(({ kind }) =>
      node({ id: kind, kind, dependsOn: [], config: inputs[kind] ?? [] }),
    ),
  ];
  const plan = new Map<string, readonly string[]>();
  for (const checked of steps) {
    const stepNodes = compileStep(checked, document);
    nodes.push(...stepNodes);
    plan.set(
      checked.id,
      stepNodes.map(({ id }) => id),
    );
  }
  const resultStep = steps.find(({ id }) => id === document.result);
  const result = resultStep && { step: resultStep.id, type: outputOf(resultStep) };
  return { graph: { nodes }, plan, result };
}

/** A node of a registered kind, with `config` encoded by the step of that kind. */
function node<K extends ReviewStepKind>({
  id,
  kind,
  dependsOn,
  config,
}: {
  readonly id: string;
  readonly kind: K;
  readonly dependsOn: readonly string[];
  readonly config: ReviewStepConfig<K>;
}): FlowNode {
  return { id, kind, dependsOn, config: Schema.encodeSync(reviewSteps[kind].config)(config) };
}

/** Type of the output artifacts of a step: the accepted artifacts of its commit, or else the model
 * output. */
function outputOf({ step, output }: CheckedStep): string {
  return output.commit?.accepted.type ?? step.output;
}

/** A single `call` node for a stored-only type. For a type with a commit: a `call`, a commit node,
 * then a repair `call` and a commit node per repair round, then a `forward` with the accepted items
 * of every commit. */
function compileStep(checked: CheckedStep, document: PassDocument): FlowNode[] {
  const { id, step, output, bindings, repair } = checked;
  const inputs = upstreamNodes(bindings);
  const { commit } = output;
  if (commit === undefined) {
    return [
      node({
        id,
        kind: "call",
        dependsOn: inputs,
        config: {
          ...callConfigBase(checked, document),
          prompt: step.prompt,
          writes: outputOf(checked),
          bindings,
        },
      }),
    ];
  }

  const commitId = (round: number) => (round === 0 ? `${id}.commit` : `${id}.commit${round}`);
  // the registry has the step of the commit under its kind, and the step encodes the checked fields
  const commitConfig = Schema.encodeSync(commit.step.config)(checked.fields);
  const nodes: FlowNode[] = [
    node({
      id: `${id}.call`,
      kind: "call",
      dependsOn: inputs,
      config: {
        ...callConfigBase(checked, document),
        prompt: step.prompt,
        writes: commit.proposed.type,
        bindings,
      },
    }),
    { id: commitId(0), kind: commit.kind, dependsOn: [`${id}.call`], config: commitConfig },
  ];
  const rounds = repair?.rounds ?? 0;
  if (repair !== undefined) {
    const repairConfig: CallConfig = {
      ...callConfigBase(checked, document),
      prompt: repair.prompt,
      writes: commit.proposed.type,
      bindings: repair.bindings,
    };
    const repairInputs = upstreamNodes(repair.bindings);
    for (let round = 1; round <= rounds; round++) {
      const repairId = `${id}.repair${round}`;
      nodes.push(
        node({
          id: repairId,
          kind: "call",
          dependsOn: [commitId(round - 1), ...repairInputs],
          config: repairConfig,
        }),
        { id: commitId(round), kind: commit.kind, dependsOn: [repairId], config: commitConfig },
      );
    }
  }
  const commitIds = Array.from({ length: rounds + 1 }, (_, round) => commitId(round));
  nodes.push(
    node({ id, kind: "forward", dependsOn: commitIds, config: { types: [outputOf(checked)] } }),
  );
  return nodes;
}

function callConfigBase(
  { step, output }: CheckedStep,
  document: PassDocument,
): Omit<CallConfig, "prompt" | "writes" | "bindings"> {
  const effort = step.effort ?? document.effort;
  return {
    system: step.system ?? document.system ?? "",
    models: step.models ?? document.models,
    // the config is encoded as JSON, which has no undefined
    ...(effort !== undefined ? { effort } : {}),
    schema: output.jsonSchema,
  };
}
