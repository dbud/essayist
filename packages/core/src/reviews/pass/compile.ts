import { Record } from "effect";

import type { ForwardConfig } from "#/flow/forward.ts";
import type { FlowNode } from "#/flow/graph.ts";
import { upstreamNodes } from "#/reviews/bindings.ts";
import type { CallConfig } from "#/reviews/pipeline/steps/call.ts";
import type { CompiledPass } from "#/reviews/types.ts";

import type { CheckedPass, CheckedStep } from "./check.ts";
import { extraFields, type PassDocument, RUN_INPUTS, type RunInputValues } from "./document.ts";

/**
 * The last node of every step has the id of the step, so a reference to a step depends on it. A run
 * input gets a node only when a step refers to it, with its value from `inputs` as the config.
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
  const nodes: FlowNode[] = Record.toEntries(RUN_INPUTS)
    .filter(([id]) => referenced.has(id))
    .map(([id, kind]) => ({ id, kind, dependsOn: [], config: inputs[id] ?? {} }));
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
  return { graph: { nodes }, plan, ...(result && { result }) };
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
      {
        id,
        kind: "call",
        dependsOn: inputs,
        config: {
          ...callConfigBase(checked, document),
          prompt: step.prompt,
          writes: outputOf(checked),
          bindings,
        } satisfies CallConfig,
      },
    ];
  }

  const { kind } = commit;
  const commitConfig = extraFields(step);
  const commitId = (round: number) => (round === 0 ? `${id}.commit` : `${id}.commit${round}`);
  const nodes: FlowNode[] = [
    {
      id: `${id}.call`,
      kind: "call",
      dependsOn: inputs,
      config: {
        ...callConfigBase(checked, document),
        prompt: step.prompt,
        writes: commit.proposed.type,
        bindings,
      } satisfies CallConfig,
    },
    { id: commitId(0), kind, dependsOn: [`${id}.call`], config: commitConfig },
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
        {
          id: repairId,
          kind: "call",
          dependsOn: [commitId(round - 1), ...repairInputs],
          config: repairConfig,
        },
        { id: commitId(round), kind, dependsOn: [repairId], config: commitConfig },
      );
    }
  }
  const gatherConfig: ForwardConfig = { types: [outputOf(checked)] };
  nodes.push({
    id,
    kind: "forward",
    dependsOn: Array.from({ length: rounds + 1 }, (_, round) => commitId(round)),
    config: gatherConfig,
  });
  return nodes;
}

function callConfigBase(
  { step, output }: CheckedStep,
  document: PassDocument,
): Omit<CallConfig, "prompt" | "writes" | "bindings"> {
  return {
    system: step.system ?? document.system ?? "",
    models: step.models ?? document.models,
    schema: output.jsonSchema,
  };
}
