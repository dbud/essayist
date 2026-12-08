import type { Artifact } from "#/flow/artifact.ts";

import type { TraceEvent } from "./types.ts";

/** Nodes that completed, with their artifacts. A later `node_end` for a node wins, so a node that
 * ran again in a resumed attempt reports its newest artifacts. */
export function foldCompleted(trace: readonly TraceEvent[]): Map<string, readonly Artifact[]> {
  const completed = new Map<string, readonly Artifact[]>();
  for (const event of trace) {
    if (event.type === "node_end" && event.run.status === "completed") {
      completed.set(event.nodeId, event.run.artifacts);
    }
  }
  return completed;
}
