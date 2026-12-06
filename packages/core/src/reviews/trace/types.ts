import { Schema, Tuple } from "effect";

import { EncodedArtifact } from "#/flow/artifact.ts";
import { ReviewNodeEvent } from "#/reviews/pipeline/vocabulary.ts";

const NodeRun = Schema.Union([
  Schema.Struct({
    nodeId: Schema.String,
    status: Schema.Literal("completed"),
    startedAt: Schema.Number,
    completedAt: Schema.Number,
    // Decoded with the run's registry when the run resumes, which knows the pass's own types.
    artifacts: Schema.mutable(Schema.Array(EncodedArtifact)),
  }),
  Schema.Struct({
    nodeId: Schema.String,
    status: Schema.Literal("failed"),
    startedAt: Schema.Number,
    completedAt: Schema.Number,
    error: Schema.String,
  }),
  Schema.Struct({
    nodeId: Schema.String,
    status: Schema.Literal("skipped"),
    reason: Schema.String,
  }),
]);

export const TraceEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("node_start") }),
  Schema.Struct({ type: Schema.Literal("node_end"), run: NodeRun }),
  Schema.Struct({ type: Schema.Literal("custom"), event: ReviewNodeEvent }),
]).mapMembers(
  Tuple.map(Schema.fieldsAssign({ seq: Schema.Int, at: Schema.Number, nodeId: Schema.String })),
);
export type TraceEvent = Schema.Schema.Type<typeof TraceEvent>;
