import { distinct, sortBy } from "@std/collections";
import { Clock, Deferred, Effect, Exit, Result, Schema } from "effect";

import { asMessage, describeCause } from "#/errors.ts";

import { Artifact, encodeArtifact } from "./artifact.ts";
import { type FlowGraph, FlowGraphError, type FlowNode } from "./graph.ts";
import { inputsOf } from "./inputs.ts";
import { isSkipped, type Skipped, type Step, type StepContext } from "./step.ts";

const FinishedRunFields = {
  nodeId: Schema.String,
  startedAt: Schema.Number,
  completedAt: Schema.Number,
};

export const NodeRun = Schema.Union([
  Schema.Struct({
    ...FinishedRunFields,
    status: Schema.Literal("completed"),
    artifacts: Schema.Array(Artifact),
  }),
  Schema.Struct({ ...FinishedRunFields, status: Schema.Literal("failed"), error: Schema.String }),
  Schema.Struct({ ...FinishedRunFields, status: Schema.Literal("skipped"), reason: Schema.String }),
  Schema.Struct({
    nodeId: Schema.String,
    status: Schema.Literal("blocked"),
    reason: Schema.String,
  }),
]);
export type NodeRun = typeof NodeRun.Type;

type FinishedNodeRun = Exclude<NodeRun, { status: "blocked" }>;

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

export type Steps<E, R> = Readonly<Record<string, Step<unknown, E, R>>>;

export interface FlowRunnerOptions<E, R> {
  readonly steps: Steps<E, R>;
  /** Called per event, in emission order; a listener defect is logged and ignored. */
  readonly onEvent?: (event: FlowEvent<E>) => Effect.Effect<void>;
  /** Unbounded by default. */
  readonly maxConcurrency?: number;
}

export interface FlowRunOptions {
  /** Nodes an earlier attempt completed, with their artifacts. They are seeded, not run again, and
   * their events stay in the earlier trace. */
  readonly completed?: ReadonlyMap<string, readonly Artifact[]>;
}

interface WiredNode<E, R> {
  readonly node: FlowNode;
  readonly step: Step<unknown, E, R>;
  readonly config: unknown;
  /** `dependsOn` without repeats. */
  readonly consumes: readonly string[];
  readonly consumedBy: string[];
  /** Dependencies not completed yet. */
  remaining: number;
  launched: boolean;
}

/** By node id, in declaration order. */
type WiredGraph<E, R> = Map<string, WiredNode<E, R>>;

/** Schedules ready nodes in declaration order; a node runs at most once. Each node runs on its own
 * child fiber, so interrupting the run interrupts the nodes in flight. */
export class FlowRunner<E, R = never> {
  readonly #steps: Steps<E, R>;
  readonly #onEvent?: (event: FlowEvent<E>) => Effect.Effect<void>;
  readonly #maxConcurrency: number;

  constructor({
    steps,
    onEvent,
    maxConcurrency = Number.POSITIVE_INFINITY,
  }: FlowRunnerOptions<E, R>) {
    this.#steps = steps;
    this.#onEvent = onEvent;
    this.#maxConcurrency = maxConcurrency;
  }

  run(
    graph: FlowGraph,
    options: FlowRunOptions = {},
  ): Effect.Effect<FlowRunResult, FlowGraphError, R> {
    return Effect.gen({ self: this }, function* () {
      const wiredResult = wire(graph, this.#steps);
      if (Result.isFailure(wiredResult)) {
        return yield* Effect.fail(wiredResult.failure);
      }
      const wired = wiredResult.success;

      const committed = new Map<string, readonly Artifact[]>();
      const artifacts: Artifact[] = [];
      const nodeRuns: NodeRun[] = [];
      // Each node completes its deferred once its outcome is recorded; the scheduler wakes on the
      // node id.
      const pending = new Map<string, Deferred.Deferred<string>>();
      const errors = new Map<string, string>();

      const commit = (entry: WiredNode<E, R>, produced: readonly Artifact[]): void => {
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

      const launch = (entry: WiredNode<E, R>) =>
        Effect.gen({ self: this }, function* () {
          entry.launched = true;
          const waker = yield* Deferred.make<string>();
          pending.set(entry.node.id, waker);
          const inputs = entry.consumes.flatMap((dep) => committed.get(dep) ?? []);
          // State changes happen on the fiber of the node, in completion order: record, commit,
          // then wake the scheduler.
          yield* Effect.forkChild(
            Effect.gen({ self: this }, function* () {
              const run = yield* this.#execute(entry, inputs);
              nodeRuns.push(run);
              if (run.status === "completed") commit(entry, run.artifacts);
              else if (run.status === "skipped") commit(entry, []);
              else errors.set(entry.node.id, run.error);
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
        const run: NodeRun = {
          nodeId: entry.node.id,
          status: "blocked",
          reason: blockReason(entry, wired, errors),
        };
        nodeRuns.push(run);
        yield* this.#emit({ type: "node_end", nodeId: entry.node.id, run });
      }

      const position = new Map(wired.keys().map((nodeId, index) => [nodeId, index] as const));
      return {
        status: errors.size === 0 ? "completed" : "failed",
        errors: [...errors.values()],
        nodeRuns: sortBy(nodeRuns, (run) => position.get(run.nodeId) ?? 0),
        artifacts,
      } satisfies FlowRunResult;
    });
  }

  #execute(
    { node, step, config }: WiredNode<E, R>,
    inputs: readonly Artifact[],
  ): Effect.Effect<FinishedNodeRun, never, R> {
    return Effect.gen({ self: this }, function* () {
      const startedAt = yield* Clock.currentTimeMillis;
      yield* this.#emit({ type: "node_start", nodeId: node.id });
      const context: StepContext<E> = {
        inputs: inputsOf(inputs),
        emit: (event) => this.#emit({ type: "custom", nodeId: node.id, event }),
        artifact: (artifactType, data) => encodeArtifact(artifactType, data, node.id),
      };
      const exit = yield* step.run(config, context).pipe(Effect.withErrorReporting, Effect.exit);
      const completedAt = yield* Clock.currentTimeMillis;
      const run = finishedRun(node.id, startedAt, completedAt, exit);
      yield* this.#emit({ type: "node_end", nodeId: node.id, run });
      return run;
    }).pipe(Effect.annotateLogs({ nodeId: node.id }));
  }

  /** A crash of the listener is reported, and the run goes on. */
  #emit(event: FlowEvent<E>): Effect.Effect<void> {
    return (this.#onEvent?.(event) ?? Effect.void).pipe(
      Effect.withErrorReporting,
      Effect.catchDefect((defect) =>
        Effect.logError("flow event listener failed", { error: asMessage(defect) }),
      ),
    );
  }
}

/** Rejects a broken graph before any node runs. */
function wire<E, R>(
  graph: FlowGraph,
  steps: Steps<E, R>,
): Result.Result<WiredGraph<E, R>, FlowGraphError> {
  const wired: WiredGraph<E, R> = new Map();

  for (const node of graph.nodes) {
    if (wired.has(node.id)) {
      return Result.fail(new FlowGraphError({ message: `duplicate node id "${node.id}"` }));
    }
    if (!Object.hasOwn(steps, node.kind)) {
      return Result.fail(new FlowGraphError({ message: `no step for node kind "${node.kind}"` }));
    }
    const step = steps[node.kind];
    const config = Schema.decodeUnknownExit(step.config)(node.config);
    if (Exit.isFailure(config)) {
      return Result.fail(
        new FlowGraphError({
          message: `node "${node.id}" has an invalid config for kind "${node.kind}": ${describeCause(config.cause)}`,
        }),
      );
    }
    const consumes = distinct(node.dependsOn);
    wired.set(node.id, {
      node,
      step,
      config: config.value,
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
            message: `node "${entry.node.id}" depends on unknown node "${dep}"`,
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
    return Result.fail(new FlowGraphError({ message: `cycle detected: ${stuck.join(", ")}` }));
  }
  return Result.succeed(wired);
}

/** The reason a node never ran: its nearest failed dependency. */
function blockReason<E, R>(
  entry: WiredNode<E, R>,
  wired: WiredGraph<E, R>,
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

function finishedRun(
  nodeId: string,
  startedAt: number,
  completedAt: number,
  exit: Exit.Exit<readonly Artifact[] | Skipped, Error>,
): FinishedNodeRun {
  const finished = { nodeId, startedAt, completedAt };
  if (Exit.isFailure(exit)) {
    return { ...finished, status: "failed", error: describeCause(exit.cause) };
  }
  if (isSkipped(exit.value)) {
    return { ...finished, status: "skipped", reason: exit.value.reason };
  }
  return {
    ...finished,
    status: "completed",
    artifacts: exit.value.map((artifact) => ({ ...artifact, producedBy: nodeId })),
  };
}
