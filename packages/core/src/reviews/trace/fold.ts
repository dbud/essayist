import { Effect, Schema } from "effect";

import type { EncodedArtifact } from "#/flow/artifact.ts";

import type { TraceEvent } from "./types.ts";

export class ResumeError extends Schema.TaggedError<ResumeError>()("ResumeError", {
  nodeId: Schema.String,
  reason: Schema.String,
}) {
  override get message() {
    return `can't resume: the artifacts of node "${this.nodeId}" no longer match their types: ${this.reason}`;
  }
}

/** Nodes that completed, with their artifacts decoded by `artifact`. A later `node_end` for a node
 * wins, so a node re-run in a resumed attempt reports its newest artifacts. */
export function foldCompleted<A>(
  trace: readonly TraceEvent[],
  artifact: Schema.Codec<A, EncodedArtifact>,
): Effect.Effect<Map<string, A[]>, ResumeError> {
  const stored = new Map<string, readonly EncodedArtifact[]>();
  for (const event of trace) {
    if (event.type !== "node_end") continue;
    if (event.run.status !== "completed") continue;
    stored.set(event.nodeId, event.run.artifacts);
  }
  const decode = Schema.decodeUnknownEffect(Schema.mutable(Schema.Array(artifact)));
  return Effect.forEach(stored, ([nodeId, artifacts]) =>
    decode(artifacts).pipe(
      Effect.map((decoded) => [nodeId, decoded] as const),
      Effect.mapError((error) => new ResumeError({ nodeId, reason: error.message })),
    ),
  ).pipe(Effect.map((entries) => new Map(entries)));
}
