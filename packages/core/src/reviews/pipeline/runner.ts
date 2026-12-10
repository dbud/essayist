import { distinct } from "@std/collections";
import {
  type Cause,
  Clock,
  type Context,
  Effect,
  Exit,
  Fiber,
  Option,
  Queue,
  Result,
  Schema,
} from "effect";

import { asMessage } from "#/errors.ts";
import type { Files } from "#/files/service.ts";
import type { Artifact } from "#/flow/artifact.ts";
import { inputsOf } from "#/flow/inputs.ts";
import { type FlowEvent, FlowRunner } from "#/flow/runner.ts";
import { Ids } from "#/idsRef.ts";
import type { Marks } from "#/marks/service.ts";
import type { ModelClient } from "#/model/service.ts";
import { dataOf } from "#/reviews/bindings.ts";
import { ReviewPin } from "#/reviews/pin.ts";
import { type ReviewRunMissingError, ReviewRuns } from "#/reviews/service.ts";
import { foldCompleted } from "#/reviews/trace/fold.ts";
import { logTraceEvent } from "#/reviews/trace/log.ts";
import { TraceEvents } from "#/reviews/trace/service.ts";
import type { TraceEvent } from "#/reviews/trace/types.ts";
import type { CompiledPass, ReviewRun, RunResult } from "#/reviews/types.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import type { ReviewNodeEvent } from "./events.ts";
import { tolerate } from "./observer/tolerate.ts";
import type { ReviewObserver } from "./observer/types.ts";
import { ReviewPacing } from "./pacing.ts";
import { type ReviewServices, reviewSteps } from "./steps.ts";

/** Services the review pass runs on: the steps pull them from context. */
type RunnerServices =
  | ReviewRuns
  | TraceEvents
  | WorkspaceId
  | ReviewPacing
  | Files
  | Marks
  | ModelClient;

/** Another driver holds a live lease on the run. */
export class ReviewLeaseTakenError extends Schema.TaggedError<ReviewLeaseTakenError>()(
  "ReviewLeaseTakenError",
  { runId: Schema.String },
) {
  override get message() {
    return `Run ${this.runId} is claimed by another driver`;
  }
}

export type RunnerError = ReviewLeaseTakenError | ReviewRunMissingError;

/** Continue a run that did not finish, running the graph compiled when it started. */
export function resumeReviewRun(
  runId: string,
  observer: ReviewObserver,
): Effect.Effect<ReviewRun, RunnerError, RunnerServices> {
  return Effect.gen(function* () {
    const runs = yield* ReviewRuns;
    const traces = yield* TraceEvents;
    const run = yield* runs.getRun(runId);
    const compiled = yield* runs.getCompiledPass(runId);
    // Pick up the trace where the previous attempt left off.
    const priorTrace = yield* traces.get(run.id);
    const priorLastSeq = priorTrace.at(-1)?.seq;
    const seq = priorLastSeq === undefined ? 0 : priorLastSeq + 1;
    return yield* Effect.annotateLogs(execute(compiled, run, seq, priorTrace, tolerate(observer)), {
      runId: run.id,
    });
  });
}

/** Claim the lease on the run for a new owner. Fails when another driver
 * holds a live lease. */
function claim(
  runs: Context.Service.Shape<typeof ReviewRuns>,
  runId: string,
  staleMs: number,
): Effect.Effect<string, ReviewLeaseTakenError, WorkspaceId> {
  return Effect.gen(function* () {
    const ids = yield* Ids;
    const owner = ids.next();
    const claimed = yield* runs.claimRun(runId, { owner, staleMs });
    if (Option.isNone(claimed)) {
      return yield* Effect.fail(new ReviewLeaseTakenError({ runId }));
    }
    return owner;
  });
}

function heartbeatLoop(
  runs: Context.Service.Shape<typeof ReviewRuns>,
  wsId: string,
  runId: string,
  owner: string,
  heartbeatMs: number,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    let warnedLeaseLost = false;
    while (true) {
      // The write completes before the loop sleeps, so heartbeats never overlap; it is also
      // uninterruptible, so the drive's teardown only interrupts between heartbeats.
      const held = yield* Effect.exit(
        Effect.uninterruptible(
          Effect.provideService(runs.heartbeatRun(runId, owner), WorkspaceId, { wsId }),
        ),
      );
      if (Exit.isFailure(held)) {
        yield* Effect.logError("review run heartbeat failed", held.cause);
      } else if (!held.value && !warnedLeaseLost) {
        warnedLeaseLost = true;
        yield* Effect.logWarning("review run lease lost", { runId });
      }
      yield* Effect.sleep(heartbeatMs);
    }
  });
}

function execute(
  { graph, result: resultOutput }: CompiledPass,
  run: ReviewRun,
  seq: number,
  priorTrace: TraceEvent[],
  observer: ReviewObserver,
): Effect.Effect<ReviewRun, RunnerError, RunnerServices> {
  return Effect.gen(function* () {
    const runs = yield* ReviewRuns;
    const traces = yield* TraceEvents;
    const { wsId } = yield* WorkspaceId;
    const { heartbeatMs, staleMs } = yield* ReviewPacing;
    const owner = yield* claim(runs, run.id, staleMs);
    const settled = (
      done: ReviewRun,
    ): Effect.Effect<ReviewRun, ReviewRunMissingError, WorkspaceId> =>
      Effect.gen(function* () {
        yield* observer.onSettled(done);
        return done;
      });

    // Events are logged and seq-stamped where they happen; a writer fiber appends them through a
    // queue, off the emission path.
    const queue = yield* Queue.unbounded<TraceEvent, Cause.Done>();
    const record = (event: FlowEvent<ReviewNodeEvent>): Effect.Effect<void> =>
      Effect.gen(function* () {
        const at = yield* Clock.currentTimeMillis;
        const entry: TraceEvent = { seq: seq++, at, ...event };
        yield* Queue.offer(queue, entry);
        yield* logTraceEvent(entry);
      });

    /** Appends and delivers events until the queue ends; a storage fault fails the writer, and
     * joining it re-raises the fault into the run. */
    const writer = Effect.gen(function* () {
      while (true) {
        const next = yield* Effect.result(Queue.take(queue));
        if (Result.isFailure(next)) break;
        yield* Effect.uninterruptible(
          Effect.andThen(traces.append(run.id, next.success), observer.onTrace(next.success)),
        );
      }
    });

    // Prove life right away, then stay proven on the interval.
    const fiber = yield* Effect.forkChild(heartbeatLoop(runs, wsId, run.id, owner, heartbeatMs));
    const writerFiber = yield* Effect.forkChild(writer);

    // The native steps read their services from context.
    const flow = new FlowRunner<ReviewNodeEvent, ReviewServices>({
      steps: reviewSteps,
      onEvent: record,
    });

    // A graph the runner rejects fails the run.
    const flowRun = flow.run(graph, { completed: foldCompleted(priorTrace) }).pipe(
      Effect.provideService(WorkspaceId, { wsId }),
      Effect.provideService(ReviewPin, {
        runId: run.id,
        fileId: run.fileId,
        versionId: run.versionId,
      }),
    );
    const flowOutcome = yield* Effect.result(flowRun);
    // The heartbeat stops before the terminal write. No more events arrive, so the writer drains
    // the queue and finishes; joining it stores the whole trace before the run settles, and re-
    // raises a storage fault.
    yield* Fiber.interrupt(fiber);
    yield* Queue.end(queue);
    yield* Fiber.join(writerFiber);

    if (Result.isFailure(flowOutcome)) {
      return yield* settled(yield* runs.failRun(run.id, asMessage(flowOutcome.failure)));
    }

    const result = flowOutcome.success;
    if (result.status === "failed") {
      return yield* settled(yield* runs.failRun(run.id, distinct(result.errors).join("; ")));
    }

    if (resultOutput === undefined) return yield* settled(yield* runs.completeRun(run.id));
    const output = resultOf(result.artifacts, resultOutput);
    if (Option.isNone(output)) {
      const { step, type } = resultOutput;
      return yield* settled(yield* runs.failRun(run.id, `step "${step}" wrote no "${type}"`));
    }
    return yield* settled(yield* runs.completeRun(run.id, output.value));
  });
}

/** The output of the result step, from the artifacts of its last node, which carries the id of the
 * step. */
function resultOf(
  artifacts: readonly Artifact[],
  { step, type }: NonNullable<CompiledPass["result"]>,
): Option.Option<RunResult> {
  const written = inputsOf(artifacts)
    .from(step)
    .filter((artifact) => artifact.type === type);
  return Option.map(dataOf(written), (data) => ({ type, data }));
}
