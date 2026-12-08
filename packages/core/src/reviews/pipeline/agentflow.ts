import type { FlowGraph, FlowNode } from "#/flow/graph.ts";

import type { ReviewStepKind } from "./steps.ts";

/** Stored graphs can hold kinds that no longer exist; a missing kind falls back to `task`. */
const SHAPES: Readonly<Record<string, string>> = {
  source: "input",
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

/** Derived mark node ids start with "<unitId>."; other ids are bare unit
 * nodes or the source. */
function unitIdOf(id: string): string {
  const dot = id.indexOf(".");
  return dot === -1 ? id : id.slice(0, dot);
}

/**
 * An agentflow-beta definition of a built review graph: the source in a global block, multi-node
 * units in flow containers (single-node units stay bare), and dependsOn as sequence edges. Label =
 * the real node id, so sanitized ids stay parseable while the boxes read exactly like the graph.
 */
export function agentflowDefinition(graph: FlowGraph): string {
  const lines: string[] = ["agentflow-beta TB"];
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const containers = new Map<string, FlowNode[]>();
  const sources: FlowNode[] = [];

  for (const node of graph.nodes) {
    if (node.kind === "source") {
      sources.push(node);
      continue;
    }
    const unit = unitIdOf(node.id);
    const group = containers.get(unit);
    if (group) group.push(node);
    else containers.set(unit, [node]);
  }

  if (sources.length > 0) {
    lines.push("", "global");
    for (const node of sources) lines.push(`  ${declare(node)}`);
    lines.push("end");
  }

  for (const [unit, nodes] of containers) {
    if (nodes.length === 1) {
      lines.push("", declare(nodes[0]));
      continue;
    }
    lines.push("", `flow ${safeId(unit)}["${safeLabel(unit)}"]`);
    for (const node of nodes) lines.push(`  ${declare(node)}`);
    lines.push("");
    for (const node of nodes) {
      for (const dep of node.dependsOn) {
        if (dep === node.id) continue;
        const upstream = nodeById.get(dep);
        if (upstream && upstream.kind !== "source" && unitIdOf(dep) === unit) {
          lines.push(`  ${safeId(dep)} --> ${safeId(node.id)}`);
        }
      }
    }
    lines.push("end");
  }

  const cross: string[] = [];
  for (const node of graph.nodes) {
    for (const dep of node.dependsOn) {
      const upstream = nodeById.get(dep);
      if (!upstream) continue;
      if (unitIdOf(dep) === unitIdOf(node.id)) continue;
      cross.push(`${safeId(dep)} --> ${safeId(node.id)}`);
    }
  }
  if (cross.length > 0) lines.push("", ...cross);

  return lines.join("\n");
}
