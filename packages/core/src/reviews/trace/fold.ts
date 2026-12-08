import type { Artifact } from "#/flow/artifact.ts";

import type { TraceEvent } from "./types.ts";

/** Nodes that completed, with their artifacts, and nodes that were skipped, with none. A later
 * `node_end` for a node wins, so a node that ran again in a resumed attempt reports its newest
 * artifacts. */
export function foldCompleted(trace: readonly TraceEvent[]): Map<string, readonly Artifact[]> {
  const completed = new Map<string, readonly Artifact[]>();
  for (const event of trace) {
    if (event.type !== "node_end") continue;
    if (event.run.status === "completed") completed.set(event.nodeId, event.run.artifacts);
    if (event.run.status === "skipped") completed.set(event.nodeId, []);
  }
  return completed;
}
