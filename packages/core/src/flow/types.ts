/** A generic DAG runner over typed artifacts. */

import { type Effect, Schema } from "effect";

import type { ArtifactDef } from "./artifact.ts";

export interface StepTypes {
  artifacts: Record<string, unknown>;
  events?: unknown;
}

export interface FlowTypes extends StepTypes {
  nodes: Record<string, unknown>;
}

/** Steps are typed against this view rather than the full vocabulary, so a registry can infer its
 * node kinds from its steps. */
export interface StepTypesOf<T extends FlowTypes> extends StepTypes {
  artifacts: T["artifacts"];
  events: T["events"];
}

/** Artifact type keys of a host vocabulary. */
export type ArtifactType<T extends StepTypes> = keyof T["artifacts"] & string;

/** Node kind keys of a host vocabulary. */
export type NodeKind<T extends FlowTypes> = keyof T["nodes"] & string;

/** One committed artifact, distributed over the artifact type so the
 * literals split the union. */
export type Artifact<
  T extends StepTypes = StepTypes,
  N extends ArtifactType<T> = ArtifactType<T>,
> = {
  [K in N]: {
    type: K;
    data: T["artifacts"][K];
    /** Id of the producing node, preserved by forwarding helpers. */
    producedBy: string;
  };
}[N];

/** A node in a flow. The payload is opaque host config. Kinds whose
 * vocabulary type is undefined take no payload; for the rest it is required. */
export type FlowNode<T extends FlowTypes = FlowTypes, K extends NodeKind<T> = NodeKind<T>> = {
  id: string;
  kind: K;
  /** Node ids whose committed artifacts arrive as inputs, in order. */
  dependsOn: readonly string[];
} & (undefined extends T["nodes"][K] ? { payload?: T["nodes"][K] } : { payload: T["nodes"][K] });

/** Dependency artifacts of one node, frozen at its start. */
export interface Artifacts<T extends StepTypes> {
  /** Everything committed by dependencies, in dependsOn order. */
  readonly all: readonly Artifact<T>[];
  /** Dependency data of one type, in commit order. */
  of<N extends ArtifactType<T>>(type: N): T["artifacts"][N][];
  /** Exactly one dependency datum of a type; throws on zero or several. */
  one<N extends ArtifactType<T>>(type: N): T["artifacts"][N];
  /** Dependency artifacts of one type, in commit order, with provenance. */
  allOf<N extends ArtifactType<T>>(type: N): Artifact<T, N>[];
}

export interface NodeContext<T extends StepTypes, P = unknown> {
  payload: P;
  inputs: Artifacts<T>;
  /** Emit a host event; delivered before this node's terminal event. */
  emit(event: T["events"]): Effect.Effect<void>;
  /** Create an output artifact; provenance is stamped with this node. */
  artifact<N extends ArtifactType<T>>(type: N, data: T["artifacts"][N]): Artifact<T, N>;
  /** For steps whose output type comes from config, and for rendering inputs. */
  artifactDef(type: string): ArtifactDef | undefined;
}

/** Rejected before any node runs: a duplicate id, an unknown dependency or kind, an invalid
 * payload, or a cycle. */
export class FlowGraphError extends Schema.TaggedError<FlowGraphError>()("FlowGraphError", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason;
  }
}

export interface CompletedNodeRun<T extends StepTypes = StepTypes> {
  nodeId: string;
  status: "completed";
  startedAt: number;
  completedAt: number;
  artifacts: Artifact<T>[];
}

export interface FailedNodeRun {
  nodeId: string;
  status: "failed";
  startedAt: number;
  completedAt: number;
  error: string;
}

export interface SkippedNodeRun {
  nodeId: string;
  status: "skipped";
  reason: string;
}

/** The record of a node's execution. */
export type NodeRun<T extends StepTypes = StepTypes> =
  | CompletedNodeRun<T>
  | FailedNodeRun
  | SkippedNodeRun;

/** Lifecycle events are engine-emitted; custom events carry host events
 * emitted through the node context. */
export type FlowEvent<T extends FlowTypes = FlowTypes> =
  | { type: "node_start"; nodeId: string }
  | { type: "node_end"; nodeId: string; run: NodeRun<T> }
  | { type: "custom"; nodeId: string; event: T["events"] };

/** The graph's node elements: a union of per-kind nodes, so a literal's
 * payload must agree with its kind. */
export type FlowNodeOf<T extends FlowTypes> = {
  [K in NodeKind<T>]: FlowNode<T, K>;
}[NodeKind<T>];

export interface FlowGraph<T extends FlowTypes = FlowTypes> {
  nodes: FlowNodeOf<T>[];
}

export interface FlowRunResult<T extends FlowTypes = FlowTypes> {
  status: "completed" | "failed";
  /** Failure messages, in the order nodes failed. */
  errors: string[];
  /** One run per node, in declaration order. */
  nodeRuns: NodeRun<T>[];
  /** All committed artifacts, in commit order. */
  artifacts: Artifact<T>[];
}
