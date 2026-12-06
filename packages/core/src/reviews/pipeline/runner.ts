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

import type { ResolvedReviewPass } from "#/config/types.ts";
import { asMessage } from "#/errors.ts";
import type { Files } from "#/files/service.ts";
import { FlowRunner } from "#/flow/runner.ts";
import type { FlowEvent } from "#/flow/types.ts";
import { view } from "#/flow/view.ts";
import { Ids } from "#/idsRef.ts";
import type { Marks } from "#/marks/service.ts";
import type { ModelClient } from "#/model/service.ts";
import { type ReviewRunMissingError, ReviewRuns } from "#/reviews/service.ts";
import { foldCompleted } from "#/reviews/trace/fold.ts";
import { logTraceEvent } from "#/reviews/trace/log.ts";
import { TraceEvents } from "#/reviews/trace/service.ts";
import type { TraceEvent } from "#/reviews/trace/types.ts";
import type { ReviewRun } from "#/reviews/types.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { buildReviewGraph } from "./graph.ts";
import { tolerate } from "./observer/tolerate.ts";
import type { ReviewObserver } from "./observer/types.ts";
import { ReviewPacing } from "./pacing.ts";
import { registryFor, type ReviewServices, type ReviewTypes } from "./registry.ts";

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

/** Continue a run that did not finish, over the version it started on. */
export function resumeReviewRun(
  pass: ResolvedReviewPass,
  runId: string,
  observer: ReviewObserver,
): Effect.Effect<ReviewRun, RunnerError, RunnerServices> {
  return Effect.gen(function* () {
    const runs = yield* ReviewRuns;
    const traces = yield* TraceEvents;
    const run = yield* runs.getRun(runId);
    // Pick up the trace where the previous attempt left off.
    const priorTrace = yield* traces.get(run.id);
    const priorLastSeq = priorTrace.at(-1)?.seq;
    const seq = priorLastSeq === undefined ? 0 : priorLastSeq + 1;
    return yield* Effect.annotateLogs(execute(pass, run, seq, priorTrace, tolerate(observer)), {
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
  pass: ResolvedReviewPass,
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
    const registry = registryFor(pass.artifacts);
    const encodeArtifacts = Schema.encodeEffect(Schema.mutable(Schema.Array(registry.Artifact)));
    // The runner checked these artifacts against their schemas, so encoding them can't fail.
    const stored = (event: FlowEvent<ReviewTypes>) =>
      event.type === "node_end" && event.run.status === "completed"
        ? Effect.map(Effect.orDie(encodeArtifacts(event.run.artifacts)), (artifacts) => ({
            ...event,
            run: { ...event.run, artifacts },
          }))
        : Effect.succeed(event);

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
    const record = (event: FlowEvent<ReviewTypes>): Effect.Effect<void> =>
      Effect.gen(function* () {
        const at = yield* Clock.currentTimeMillis;
        const entry: TraceEvent = { seq: seq++, at, ...(yield* stored(event)) };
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
    const flow = new FlowRunner<ReviewTypes, ReviewServices>({
      registry,
      onEvent: record,
    });

    // A trace that no longer decodes or a graph that fails to build fails the run.
    const flowRun = Effect.all([
      foldCompleted(priorTrace, registry.Artifact),
      buildReviewGraph(pass, { runId: run.id, fileId: run.fileId, versionId: run.versionId }),
    ]).pipe(
      Effect.flatMap(([completed, { graph }]) => flow.run(graph, { completed })),
      Effect.provideService(WorkspaceId, { wsId }),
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
      return yield* settled(yield* runs.failRun(run.id, result.errors.join("; ")));
    }

    // A pass with no summary unit commits none, and `one` throws.
    //
    // TODO -- once a pass can carry several summary units, add a node taking those `summary`
    // artifacts and producing one `writeup` artifact, so the run yields a single value here.
    const tail = yield* Effect.result(
      Effect.gen(function* () {
        const summary = yield* Effect.try({
          try: () => view<ReviewTypes>(result.artifacts).one("summary").summary,
          catch: () => new SummaryMissingError(),
        });
        const done = yield* runs.completeRun(run.id, summary);
        return { summary, done };
      }),
    );
    if (Result.isFailure(tail)) {
      return yield* settled(yield* runs.failRun(run.id, asMessage(tail.failure)));
    }
    return yield* settled(tail.success.done);
  });
}

/** The pass committed no summary artifact for the run to finish with. */
class SummaryMissingError extends Schema.TaggedError<SummaryMissingError>()(
  "SummaryMissingError",
  {},
) {
  override get message() {
    return "the run committed no summary artifact";
  }
}
