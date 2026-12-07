import { distinct, sortBy } from "@std/collections";
import { Clock, Deferred, Effect, Exit, Result, Schema } from "effect";

import { asMessage, describeCause } from "#/errors.ts";

import { Artifact, type ArtifactDef } from "./artifact.ts";
import type { StepDef } from "./step.ts";
import type {
  ArtifactType,
  CompletedNodeRun,
  FailedNodeRun,
  FlowGraph,
  FlowNode,
  FlowTypes,
  NodeContext,
  NodeKind,
  SkippedNodeRun,
  StepTypesOf,
} from "./types.ts";
import { FlowGraphError } from "./types.ts";
import { view } from "./view.ts";

export const NodeRun = Schema.Union([
  Schema.Struct({
    nodeId: Schema.String,
    status: Schema.Literal("completed"),
    startedAt: Schema.Number,
    completedAt: Schema.Number,
    artifacts: Schema.Array(Artifact),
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
export type NodeRun = typeof NodeRun.Type;

/** `custom` events carry the events of steps. */
export function FlowEvent<E>(event: Schema.Codec<E, Schema.Json>) {
  return Schema.Union([
    Schema.Struct({ type: Schema.Literal("node_start"), nodeId: Schema.String }),
    Schema.Struct({ type: Schema.Literal("node_end"), nodeId: Schema.String, run: NodeRun }),
    Schema.Struct({ type: Schema.Literal("custom"), nodeId: Schema.String, event }),
  ]);
}
export type FlowEvent<E> = ReturnType<typeof FlowEvent<E>>["Type"];

export interface FlowRunResult {
  readonly status: "completed" | "failed";
  /** In failure order. */
  readonly errors: readonly string[];
  /** In declaration order. */
  readonly nodeRuns: readonly NodeRun[];
  /** In production order. */
  readonly artifacts: readonly Artifact[];
}

/** The parts of a `Registry` the runner uses. */
export interface FlowRegistry<T extends FlowTypes, R = never> {
  readonly artifacts: { readonly [N in ArtifactType<T>]: ArtifactDef<T["artifacts"][N]> };
  readonly steps: { readonly [K in NodeKind<T>]: StepDef<StepTypesOf<T>, T["nodes"][K], R> };
}

export interface FlowRunnerOptions<T extends FlowTypes, R = never> {
  registry: FlowRegistry<T, R>;
  /** Called per event, in emission order; a listener defect is logged and
   * ignored. */
  onEvent?: (event: FlowEvent<T>) => Effect.Effect<void>;
  /** Max nodes executing at once. Default unbounded. */
  maxConcurrency?: number;
}

export interface FlowRunOptions<T extends FlowTypes> {
  /** Nodes an earlier attempt completed, with what they committed. Skipped
   * and seeded; their events stay in the trace rather than replaying here. */
  completed?: ReadonlyMap<string, Artifact<T>[]>;
}

/** Scheduling state for a node. */
interface WiredNode<T extends FlowTypes> {
  node: FlowNode<T, NodeKind<T>>;
  /** Deduped dependsOn list, in declared order. */
  consumes: string[];
  /** Node ids that consume this node's artifacts. */
  consumedBy: string[];
  /** Deps not yet completed. */
  remaining: number;
  launched: boolean;
}

/** Executes a graph: schedules ready nodes in declaration order and
 * commits artifacts. Nodes never re-execute. Each node runs on its own child fiber, so an
 * interrupted run takes its in-flight nodes down. */
export class FlowRunner<T extends FlowTypes, R = never> {
  #steps: Map<string, StepDef<StepTypesOf<T>, unknown, R>>;
  #artifacts: Map<string, ArtifactDef>;
  #onEvent?: (event: FlowEvent<T>) => Effect.Effect<void>;
  #maxConcurrency: number;

  constructor({
    registry,
    onEvent,
    maxConcurrency = Number.POSITIVE_INFINITY,
  }: FlowRunnerOptions<T, R>) {
    // Steps are stored with an unknown payload type. This is safe because wiring checks each
    // payload against its step's schema.
    this.#steps = new Map(Object.entries<StepDef<StepTypesOf<T>, unknown, R>>(registry.steps));
    this.#artifacts = new Map(Object.entries<ArtifactDef>(registry.artifacts));
    this.#onEvent = onEvent;
    this.#maxConcurrency = maxConcurrency;
  }

  run(
    graph: FlowGraph<T>,
    options: FlowRunOptions<T> = {},
  ): Effect.Effect<FlowRunResult<T>, FlowGraphError, R> {
    return Effect.gen({ self: this }, function* () {
      const wiredResult = wire(graph, this.#steps);
      if (Result.isFailure(wiredResult)) {
        return yield* Effect.fail(wiredResult.failure);
      }
      const wired = wiredResult.success;

      const committed = new Map<string, Artifact<T>[]>();
      const artifacts: Artifact<T>[] = [];
      const nodeRuns: NodeRun<T>[] = [];
      /** Completed on each node's fiber once its outcome is recorded;
       * the scheduler wakes on the node id. */
      const pending = new Map<string, Deferred.Deferred<string>>();
      const errors = new Map<string, string>();

      const commit = (entry: WiredNode<T>, produced: Artifact<T>[]): void => {
        committed.set(entry.node.id, produced);
        artifacts.push(...produced);
        for (const id of entry.consumedBy) {
          const consumer = wired.get(id);
          if (consumer !== undefined) consumer.remaining -= 1;
        }
      };

      for (const entry of wired.values()) {
        const completed = options.completed?.get(entry.node.id);
        if (completed === undefined) continue;
        commit(entry, completed);
        entry.launched = true;
      }

      const launch = (entry: WiredNode<T>) =>
        Effect.gen({ self: this }, function* () {
          entry.launched = true;
          const waker = yield* Deferred.make<string>();
          pending.set(entry.node.id, waker);
          const inputs = entry.consumes.flatMap((dep) => committed.get(dep) ?? []);
          // Mutations stay on the engine's single thread, on the node's fiber in completion order:
          // record, commit, then wake the scheduler.
          yield* Effect.forkChild(
            Effect.gen({ self: this }, function* () {
              const run = yield* this.#execute(entry.node, inputs);
              nodeRuns.push(run);
              if (run.status === "completed") {
                commit(entry, run.artifacts);
              } else {
                errors.set(entry.node.id, run.error);
              }
              yield* Deferred.succeed(waker, entry.node.id);
            }),
          );
        });

      while (true) {
        for (const entry of wired.values()) {
          if (pending.size >= this.#maxConcurrency) break;
          if (!entry.launched && entry.remaining === 0) {
            yield* launch(entry);
          }
        }
        if (pending.size === 0) break;
        const doneId = yield* Effect.raceAll(
          [...pending.values()].map((waker) => Deferred.await(waker)),
        );
        pending.delete(doneId);
      }

      for (const entry of wired.values().filter((candidate) => !candidate.launched)) {
        const run: SkippedNodeRun = {
          nodeId: entry.node.id,
          status: "skipped",
          reason: skipReason(entry, wired, errors),
        };
        nodeRuns.push(run);
        yield* this.#emit({ type: "node_end", nodeId: entry.node.id, run });
      }

      const position = new Map(wired.keys().map((nodeId, index) => [nodeId, index] as const));
      const status: FlowRunResult<T>["status"] = errors.size === 0 ? "completed" : "failed";
      return {
        status,
        errors: [...errors.values()],
        nodeRuns: sortBy(nodeRuns, (run) => position.get(run.nodeId) ?? 0),
        artifacts,
      };
    });
  }

  #execute(
    node: FlowNode<T, NodeKind<T>>,
    inputs: readonly Artifact<T>[],
  ): Effect.Effect<CompletedNodeRun<T> | FailedNodeRun, never, R> {
    return Effect.gen({ self: this }, function* () {
      const startedAt = yield* Clock.currentTimeMillis;
      yield* this.#emit({ type: "node_start", nodeId: node.id });

      const context: NodeContext<StepTypesOf<T>> = {
        payload: node.payload,
        // Artifact<T> and Artifact<StepTypesOf<T>> are the same type; TypeScript can't prove it for
        // a generic T.
        inputs: view(inputs as readonly Artifact<StepTypesOf<T>>[]),
        emit: (event) => this.#emit({ type: "custom", nodeId: node.id, event }),
        artifact: (type, data) => ({
          type,
          data,
          producedBy: node.id,
        }),
        artifactDef: (type) => this.#artifacts.get(type),
      };
      const step = this.#steps.get(node.kind);
      const attempt: Effect.Effect<Artifact<T>[], Error, R> =
        step === undefined
          ? Effect.fail(new Error(`no step for node kind "${node.kind}"`))
          : Effect.flatMap(step.execute(node.payload, context), (produced) =>
              this.#checkArtifacts(produced),
            );
      const exit = yield* Effect.exit(attempt);
      const completedAt = yield* Clock.currentTimeMillis;

      const run: CompletedNodeRun<T> | FailedNodeRun = Exit.isSuccess(exit)
        ? {
            nodeId: node.id,
            status: "completed",
            startedAt,
            completedAt,
            artifacts: exit.value,
          }
        : {
            nodeId: node.id,
            status: "failed",
            startedAt,
            completedAt,
            error: describeCause(exit.cause),
          };
      yield* this.#emit({ type: "node_end", nodeId: node.id, run });
      return run;
    });
  }

  /** Rejects invalid artifacts before they are committed or written to a trace. */
  #checkArtifacts(produced: Artifact<T>[]): Effect.Effect<Artifact<T>[], Error> {
    for (const { type, data } of produced) {
      const def = this.#artifacts.get(type);
      if (def === undefined) {
        return Effect.fail(new Error(`unknown artifact type "${type}"`));
      }
      const checked = Schema.decodeUnknownExit(Schema.toType(def.schema))(data);
      if (Exit.isFailure(checked)) {
        return Effect.fail(
          new Error(`invalid "${type}" artifact: ${describeCause(checked.cause)}`),
        );
      }
    }
    return Effect.succeed(produced);
  }

  /** A listener defect is logged and dropped, not failed into the run. */
  #emit(event: FlowEvent<T>): Effect.Effect<void> {
    return Effect.catchDefect(this.#onEvent?.(event) ?? Effect.void, (defect) =>
      Effect.logError("flow event listener failed", {
        error: asMessage(defect),
      }),
    );
  }
}

/** Wires the graph for execution, rejecting broken graphs before any
 * node runs. */
function wire<T extends FlowTypes, R>(
  graph: FlowGraph<T>,
  steps: Map<string, StepDef<StepTypesOf<T>, unknown, R>>,
): Result.Result<Map<string, WiredNode<T>>, FlowGraphError> {
  const wired = new Map<string, WiredNode<T>>();

  for (const node of graph.nodes) {
    if (wired.has(node.id)) {
      return Result.fail(new FlowGraphError({ reason: `duplicate node id "${node.id}"` }));
    }
    const step = steps.get(node.kind);
    if (step === undefined) {
      return Result.fail(
        new FlowGraphError({
          reason: `no step for node kind "${node.kind}"`,
        }),
      );
    }
    // toType: a graph holds decoded values, not their JSON encoding.
    const checked = Schema.decodeUnknownExit(Schema.toType(step.payload))(node.payload);
    if (Exit.isFailure(checked)) {
      return Result.fail(
        new FlowGraphError({
          reason: `node "${node.id}" has an invalid payload for kind "${node.kind}": ${describeCause(checked.cause)}`,
        }),
      );
    }
    const consumes = distinct(node.dependsOn);
    wired.set(node.id, {
      node,
      consumes,
      consumedBy: [],
      remaining: consumes.length,
      launched: false,
    });
  }
  for (const entry of wired.values()) {
    for (const dep of entry.consumes) {
      const upstream = wired.get(dep);
      if (upstream === undefined) {
        return Result.fail(
          new FlowGraphError({
            reason: `node "${entry.node.id}" depends on unknown node "${dep}"`,
          }),
        );
      }
      upstream.consumedBy.push(entry.node.id);
    }
  }

  // Leftover in-degree after the drain is a cycle.
  const drained = new Map<string, number>();
  for (const [id, entry] of wired) {
    drained.set(id, entry.remaining);
  }
  const queue = wired
    .values()
    .filter((entry) => entry.remaining === 0)
    .map((entry) => entry.node.id)
    .toArray();
  while (queue.length > 0) {
    const id = queue.shift() ?? "";
    for (const consumer of wired.get(id)?.consumedBy ?? []) {
      const left = (drained.get(consumer) ?? 1) - 1;
      drained.set(consumer, left);
      if (left === 0) queue.push(consumer);
    }
  }
  const stuck = wired
    .values()
    .filter((entry) => (drained.get(entry.node.id) ?? 0) > 0)
    .map((entry) => entry.node.id)
    .toArray();
  if (stuck.length > 0) {
    return Result.fail(new FlowGraphError({ reason: `cycle detected: ${stuck.join(", ")}` }));
  }
  return Result.succeed(wired);
}

/** The reason a node never ran: its nearest failed dependency. */
function skipReason<T extends FlowTypes>(
  entry: WiredNode<T>,
  wired: Map<string, WiredNode<T>>,
  errors: Map<string, string>,
): string {
  const visited = new Set<string>([entry.node.id]);
  const queue = [...entry.consumes];
  while (queue.length > 0) {
    const id = queue.shift() ?? "";
    if (visited.has(id)) continue;
    visited.add(id);
    const error = errors.get(id);
    if (error !== undefined) {
      return `dependency "${id}" failed: ${error}`;
    }
    const upstream = wired.get(id);
    if (upstream !== undefined && !upstream.launched) {
      queue.push(...upstream.consumes);
    }
  }
  return `upstream failure: ${[...errors.values()].join("; ")}`;
}
