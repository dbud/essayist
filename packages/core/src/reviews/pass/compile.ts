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

/** A single `call` node for a stored-only type. For a type that commits: a `call`, a `commit`,
 * then a `repair` and a `commit` per repair round, then a `forward` with the accepted items of
 * every commit. */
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

  const proposed = `${step.output}.proposed`;
  const commit: CommitConfig = { output: step.output, pin, fields: extraFields(step) };
  const nodes: FlowNode[] = [
    {
      id: `${id}.call`,
      kind: "call",
      dependsOn: inputs,
      config: {
        ...callConfigBase(checked, document),
        prompt: step.prompt,
        writes: proposed,
      } satisfies CallConfig,
    },
    { id: `${id}.commit`, kind: "commit", dependsOn: [`${id}.call`], config: commit },
  ];
  const commits = [`${id}.commit`];
  if (step.repair !== undefined) {
    const repair: CallConfig = {
      ...callConfigBase(checked, document),
      prompt: step.repair.prompt,
      writes: proposed,
    };
    for (let round = 1; round <= (step.repair.rounds ?? 1); round++) {
      const before = commits[commits.length - 1];
      nodes.push(
        {
          id: `${id}.repair${round}`,
          kind: "repair",
          dependsOn: [before, ...repairInputs],
          config: repair,
        },
        {
          id: `${id}.commit${round}`,
          kind: "commit",
          dependsOn: [`${id}.repair${round}`],
          config: commit,
        },
      );
      commits.push(`${id}.commit${round}`);
    }
  }
  const gather: ForwardConfig = { types: [step.output] };
  nodes.push({ id, kind: "forward", dependsOn: commits, config: gather });
  return nodes;
}

function callConfigBase(
  { step, output, scope }: CheckedStep,
  document: PassDocument,
): Omit<CallConfig, "prompt" | "writes"> {
  return {
    system: step.system ?? document.system ?? "",
    models: step.models ?? document.models,
    schema: output.jsonSchema,
    constants: Object.fromEntries(
      Object.entries(scope).flatMap(([name, binding]) =>
        binding.kind === "constant" ? [[name, binding.value]] : [],
      ),
    ),
  };
}
