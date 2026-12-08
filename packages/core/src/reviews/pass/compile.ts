import type { ForwardConfig } from "#/flow/forward.ts";
import type { FlowGraph, FlowNode } from "#/flow/graph.ts";
import type { CallConfig } from "#/reviews/pipeline/steps/call.ts";
import type { CommitConfig } from "#/reviews/pipeline/steps/commit.ts";
import type { ReviewPin } from "#/reviews/pipeline/steps/source.ts";
import type { ReviewPlan } from "#/reviews/progress.ts";

import type { CheckedPass, CheckedStep } from "./check.ts";
import { ESSAY, extraFields, type PassDocument } from "./document.ts";

export interface CompiledPass {
  readonly graph: FlowGraph;
  readonly plan: ReviewPlan;
}

/** The last node of every step has the id of the step, so a reference to a step depends on it. */
export function compilePass({ document, steps }: CheckedPass, pin: ReviewPin): CompiledPass {
  const nodes: FlowNode[] = [{ id: ESSAY, kind: "source", dependsOn: [], config: pin }];
  const plan = new Map<string, readonly string[]>();
  for (const checked of steps) {
    const stepNodes = compileStep(checked, document, pin);
    nodes.push(...stepNodes);
    plan.set(
      checked.id,
      stepNodes.map(({ id }) => id),
    );
  }
  return { graph: { nodes }, plan };
}

/** A single `call` node for a stored-only type. For a type that commits: a `call`, a commit node
 * of kind `<output>.commit`, then a `repair` and a commit node per repair round, then a `forward`
 * with the accepted items of every commit. */
function compileStep(checked: CheckedStep, document: PassDocument, pin: ReviewPin): FlowNode[] {
  const { id, step, output, inputs, repairInputs } = checked;
  if (!output.commits) {
    return [
      {
        id,
        kind: "call",
        dependsOn: inputs,
        config: {
          ...callConfigBase(checked, document),
          prompt: step.prompt,
          writes: step.output,
        } satisfies CallConfig,
      },
    ];
  }

  const proposedType = `${step.output}.proposed`;
  const commitKind = `${step.output}.commit`;
  const commitConfig: CommitConfig = { pin, fields: extraFields(step) };
  const commitId = (round: number) => (round === 0 ? `${id}.commit` : `${id}.commit${round}`);
  const nodes: FlowNode[] = [
    {
      id: `${id}.call`,
      kind: "call",
      dependsOn: inputs,
      config: {
        ...callConfigBase(checked, document),
        prompt: step.prompt,
        writes: proposedType,
      } satisfies CallConfig,
    },
    { id: commitId(0), kind: commitKind, dependsOn: [`${id}.call`], config: commitConfig },
  ];
  const { repair } = step;
  const rounds = repair === undefined ? 0 : (repair.rounds ?? 1);
  if (repair !== undefined) {
    const repairConfig: CallConfig = {
      ...callConfigBase(checked, document),
      prompt: repair.prompt,
      writes: proposedType,
    };
    for (let round = 1; round <= rounds; round++) {
      const repairId = `${id}.repair${round}`;
      nodes.push(
        {
          id: repairId,
          kind: "repair",
          dependsOn: [commitId(round - 1), ...repairInputs],
          config: repairConfig,
        },
        { id: commitId(round), kind: commitKind, dependsOn: [repairId], config: commitConfig },
      );
    }
  }
  const gatherConfig: ForwardConfig = { types: [step.output] };
  nodes.push({
    id,
    kind: "forward",
    dependsOn: Array.from({ length: rounds + 1 }, (_, round) => commitId(round)),
    config: gatherConfig,
  });
  return nodes;
}

function callConfigBase(
  { step, output, bindings }: CheckedStep,
  document: PassDocument,
): Omit<CallConfig, "prompt" | "writes"> {
  return {
    system: step.system ?? document.system ?? "",
    models: step.models ?? document.models,
    schema: output.jsonSchema,
    constants: Object.fromEntries(
      Object.entries(bindings).flatMap(([name, binding]) =>
        binding.kind === "constant" ? [[name, binding.value]] : [],
      ),
    ),
  };
}
