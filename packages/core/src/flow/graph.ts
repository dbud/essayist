import { Schema } from "effect";

export const FlowNode = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  /** Inputs arrive in this order. */
  dependsOn: Schema.Array(Schema.String),
  /** Checked before any node runs, against the config schema of the step of `kind`. */
  config: Schema.Json,
});
export type FlowNode = typeof FlowNode.Type;

export const FlowGraph = Schema.Struct({ nodes: Schema.Array(FlowNode) });
export type FlowGraph = typeof FlowGraph.Type;

/** Rejected before any node runs: a duplicate id, an unknown dependency or kind, an invalid
 * config, or a cycle. */
export class FlowGraphError extends Schema.TaggedError<FlowGraphError>()("FlowGraphError", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason;
  }
}
