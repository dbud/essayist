import {
  feedTraceEvent,
  loadProgressFeed,
  ReviewRun,
  ReviewRuns,
  WorkspaceId,
  type ProgressFeed,
  type ReviewObserver,
  type RunRef,
} from "@essayist/core";
import { Cause, Effect, Option, Schema, Semaphore, Stream, SubscriptionRef } from "effect";

import type { WorkerRuntime } from "#/runtime.ts";

const KEEPALIVE_MS = 15_000;
const KEEPALIVE_TICKS = 120;

interface RunState {
  readonly feed: ProgressFeed;
  readonly settled: Option.Option<ReviewRun>;
}

export class StreamHub {
  #loading = Semaphore.makeUnsafe(1);
  #state: SubscriptionRef.SubscriptionRef<RunState> | undefined;

  constructor(private readonly rt: WorkerRuntime) {}

  /**
   * Opens a stream of the run: its progress, then the progress again whenever it changes, until the
   * run settles, the time limit is reached, or the client goes away.
   */
  stream(ref: RunRef): Promise<ReadableStream<Uint8Array>> {
    const frames = Stream.unwrap(
      this.#stateOf(ref).pipe(
        Effect.withErrorReporting,
        Effect.map(Option.match({ onNone: () => Stream.empty, onSome: framesOf })),
      ),
    ).pipe(
      Stream.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Stream.empty
          : Stream.fromEffectDrain(Effect.logError("attaching a review stream failed", cause)),
      ),
      Stream.encodeText,
    );
    return this.rt.runPromise(
      Stream.toReadableStreamEffect(frames).pipe(Effect.annotateLogs({ ...ref })),
    );
  }

  /** Sends the events of a drive to the open streams, and ends them when the run settles. */
  observer(): ReviewObserver {
    return {
      onTrace: (event) =>
        this.#update((state) => ({ ...state, feed: feedTraceEvent(state.feed, event) })),
      onSettled: (run) => this.#update((state) => ({ ...state, settled: Option.some(run) })),
    };
  }

  /**
   * Waits while the first stream reads the stored trace, so that an event stored during the read
   * still reaches the state. Before any stream opens, nobody listens, and the update is dropped.
   */
  #update(f: (state: RunState) => RunState): Effect.Effect<void> {
    return this.#loading.withPermits(1)(
      Effect.suspend(() =>
        this.#state === undefined ? Effect.void : SubscriptionRef.update(this.#state, f),
      ),
    );
  }

  /** The state of the run, read from storage by the first stream. None when there is no run. */
  #stateOf({ wsId, runId }: RunRef) {
    return this.#loading.withPermits(1)(
      Effect.gen({ self: this }, function* () {
        if (this.#state !== undefined) return Option.some(this.#state);
        const runs = yield* ReviewRuns;
        const stored = yield* Effect.all([
          runs.getRun(runId),
          loadProgressFeed({ id: runId }),
        ]).pipe(
          Effect.map(Option.some),
          Effect.catchTag("ReviewRunMissingError", () => Effect.succeedNone),
        );
        if (Option.isNone(stored)) return Option.none();
        const [run, feed] = stored.value;
        const settled = run.status === "running" ? Option.none() : Option.some(run);
        this.#state = yield* SubscriptionRef.make<RunState>({ feed, settled });
        return Option.some(this.#state);
      }).pipe(Effect.provideService(WorkspaceId, { wsId })),
    );
  }
}

/** A frame for each change of the progress, the done frame last, and pings until the time limit. */
function framesOf(state: SubscriptionRef.SubscriptionRef<RunState>): Stream.Stream<string> {
  const changes = SubscriptionRef.changes(state).pipe(
    Stream.changesWith((a, b) => a.feed.progress === b.feed.progress && a.settled === b.settled),
    Stream.takeUntil(({ settled }) => Option.isSome(settled)),
    Stream.map(({ feed, settled }) =>
      Option.match(settled, {
        onNone: () => progressFrame(feed),
        onSome: (run) => progressFrame(feed) + doneFrame(run),
      }),
    ),
  );
  // Stream.tick emits at once, so the first tick is not a ping
  const pings = Stream.tick(KEEPALIVE_MS).pipe(
    Stream.drop(1),
    Stream.take(KEEPALIVE_TICKS),
    Stream.as(": ping\n\n"),
  );
  return Stream.merge(changes, pings, { haltStrategy: "either" });
}

function progressFrame({ progress }: ProgressFeed): string {
  return `event: progress\ndata: ${JSON.stringify(progress)}\n\n`;
}

function doneFrame(run: ReviewRun): string {
  const encoded = Schema.encodeSync(ReviewRun.json)(run);
  return `event: done\ndata: ${JSON.stringify(encoded)}\n\n`;
}
