import type { FlowNode } from "#/flow/graph.ts";
import type { CompiledPass } from "#/reviews/types.ts";

import type { ReviewStepKind } from "./steps.ts";

/** Stored graphs can hold kinds that no longer exist; a missing kind falls back to `task`. */
const SHAPES: Readonly<Record<string, string>> = {
  essay: "input",
  brief: "input",
  attachments: "input",
  reviews: "input",
  call: "task",
  "marks.commit": "action",
  forward: "input",
} satisfies Record<ReviewStepKind, string>;

/** Agentflow node ids accept word characters only; real ids go to labels. */
function safeId(id: string): string {
  return id.replace(/\W/g, "_");
}

/** Labels are quoted strings; embedded quotes would break them. */
function safeLabel(label: string): string {
  return label.replace(/"/g, "'");
}

function declare(node: FlowNode): string {
  const id = safeId(node.id);
  const label = safeLabel(node.id);
  const box = id === label ? id : `${id}["${label}"]`;
  return `${box}@{ shape: ${SHAPES[node.kind] ?? "task"} }`;
}

/**
 * An agentflow-beta definition of a compiled pass: nodes outside every step (the run inputs) in a
 * global block, the nodes of a step in a flow container named by the step (a step of a single node
 * stays bare), and dependsOn as sequence edges. Each label is the real node id, so sanitized ids
 * stay parseable while the boxes read exactly like the graph.
 */
export function agentflowDefinition({ graph, plan }: CompiledPass): string {
  const lines: string[] = ["agentflow-beta TB"];
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const stepOf = new Map(
    plan.entries().flatMap(([step, nodeIds]) => nodeIds.map((nodeId) => [nodeId, step] as const)),
  );
  const global = graph.nodes.filter((node) => !stepOf.has(node.id));

  if (global.length > 0) {
    lines.push("", "global");
    for (const node of global) lines.push(`  ${declare(node)}`);
    lines.push("end");
  }

  for (const [step, nodeIds] of plan) {
    const nodes = nodeIds.flatMap((nodeId) => nodeById.get(nodeId) ?? []);
    if (nodes.length === 1) {
      lines.push("", declare(nodes[0]));
      continue;
    }
    lines.push("", `flow ${safeId(step)}["${safeLabel(step)}"]`);
    for (const node of nodes) lines.push(`  ${declare(node)}`);
    lines.push("");
    for (const node of nodes) {
      for (const dep of node.dependsOn) {
        if (stepOf.get(dep) === step) lines.push(`  ${safeId(dep)} --> ${safeId(node.id)}`);
      }
    }
    lines.push("end");
  }

  const cross = graph.nodes.flatMap((node) =>
    node.dependsOn
      .filter((dep) => nodeById.has(dep) && stepOf.get(dep) !== stepOf.get(node.id))
      .map((dep) => `${safeId(dep)} --> ${safeId(node.id)}`),
  );
  if (cross.length > 0) lines.push("", ...cross);

  return lines.join("\n");
}
