import {
  feedTraceEvent,
  loadProgressFeed,
  ReviewRun,
  ReviewRuns,
  type TraceEvents,
  WorkspaceId,
  type ProgressFeed,
  type ReviewObserver,
  type RunRef,
  type TraceEvent,
} from "@essayist/core";
import { Effect, Fiber, Option, Queue, Schema, Semaphore } from "effect";

import type { WorkerRuntime } from "#/runtime.ts";

const KEEPALIVE_MS = 15_000;
const KEEPALIVE_TICKS = 120;

const frameEncoder = new TextEncoder();

/** Put in the queue of a stream to end it. Must not reach the browser. */
const CLOSE_FRAME = "\u0000";

interface Sink {
  readonly queue: Queue.Queue<string>;
  readonly drainFiber: Fiber.Fiber<void>;
  readonly pingFiber: Fiber.Fiber<void>;
}

export class StreamHub {
  #mutex = Semaphore.makeUnsafe(1);
  #sinks = new Map<number, Sink>();
  #nextSinkId = 1;
  #feed: ProgressFeed | undefined;

  constructor(private readonly rt: WorkerRuntime) {}

  /**
   * Opens a stream of the run: the current progress, then live frames until the run settles, the
   * time limit is reached, or the client goes away.
   */
  async stream(ref: RunRef): Promise<ReadableStream<Uint8Array>> {
    const sinkId = this.#nextSinkId++;
    return new ReadableStream<Uint8Array>({
      start: (controller) =>
        this.rt.runPromise(
          this.#attach(sinkId, controller, ref).pipe(
            Effect.withErrorReporting,
            Effect.catchCause((cause) =>
              Effect.andThen(
                Effect.logError("attaching a review stream failed", cause),
                this.#endSink(sinkId),
              ),
            ),
            Effect.annotateLogs({ ...ref }),
          ),
        ),
      cancel: () => this.rt.runPromise(this.#cancelSink(sinkId)),
    });
  }

  /** Sends the events of a drive to the open streams, and ends them when the run settles. */
  observer(): ReviewObserver {
    return {
      onTrace: (event) => this.#onTrace(event),
      onSettled: (run) =>
        Effect.gen({ self: this }, function* () {
          yield* this.#publish(this.#doneFrame(run));
          yield* this.#closeSinks();
        }),
    };
  }

  #progressFrame({ progress }: ProgressFeed): string {
    return `event: progress\ndata: ${JSON.stringify(progress)}\n\n`;
  }

  #doneFrame(run: ReviewRun): string {
    const encoded = Schema.encodeSync(ReviewRun.json)(run);
    return `event: done\ndata: ${JSON.stringify(encoded)}\n\n`;
  }

  /** Under the mutex, so a new stream gets its first progress frame before any live frame. */
  #publish(frame: string): Effect.Effect<void> {
    return this.#mutex.withPermits(1)(this.#offerAll(frame));
  }

  /** Sends a progress frame when the event changes the progress. */
  #onTrace(event: TraceEvent): Effect.Effect<void> {
    return this.#mutex.withPermits(1)(
      Effect.gen({ self: this }, function* () {
        if (this.#feed === undefined) return;
        const next = feedTraceEvent(this.#feed, event);
        if (next.progress !== this.#feed.progress) {
          yield* this.#offerAll(this.#progressFrame(next));
        }
        this.#feed = next;
      }),
    );
  }

  /** Callers hold the mutex. */
  #offerAll(frame: string): Effect.Effect<void> {
    return Effect.forEach(this.#sinks.values(), (sink) => Queue.offer(sink.queue, frame), {
      discard: true,
    });
  }

  /** Holds the mutex, so no live frame comes before the first progress frame. */
  #attach(
    sinkId: number,
    controller: ReadableStreamDefaultController<Uint8Array>,
    { wsId, runId }: RunRef,
  ): Effect.Effect<void, never, TraceEvents | ReviewRuns> {
    return this.#mutex.withPermits(1)(
      Effect.gen({ self: this }, function* () {
        const queue = yield* Queue.unbounded<string>();
        // Forked on the runtime's root scope, so the fibers outlive this program.
        const drainFiber = this.rt.runFork(this.#drain(queue, controller));
        const pingFiber = this.rt.runFork(this.#keepalive(queue));
        const sink: Sink = { queue, drainFiber, pingFiber };
        this.#sinks.set(sinkId, sink);

        const runs = yield* ReviewRuns;
        const stored = yield* Effect.all([
          runs.getRun(runId),
          this.#feed === undefined ? loadProgressFeed({ id: runId }) : Effect.succeed(this.#feed),
        ]).pipe(
          Effect.map(Option.some),
          Effect.catchTag("ReviewRunMissingError", () => Effect.succeed(Option.none())),
        );
        if (Option.isNone(stored)) {
          yield* Queue.offer(sink.queue, CLOSE_FRAME);
          return;
        }

        const [run, feed] = stored.value;
        this.#feed = feed;
        yield* Queue.offer(sink.queue, this.#progressFrame(feed));
        if (run.status !== "running") {
          yield* Queue.offer(sink.queue, this.#doneFrame(run));
          yield* Queue.offer(sink.queue, CLOSE_FRAME);
        }
      }).pipe(Effect.provideService(WorkspaceId, { wsId })),
    );
  }

  /** Ends all streams. Called after the done frame, which is then their last. */
  #closeSinks(): Effect.Effect<void> {
    return this.#mutex.withPermits(1)(
      Effect.gen({ self: this }, function* () {
        for (const sinkId of this.#sinks.keys()) yield* this.#endSink(sinkId);
      }),
    );
  }

  /** Ends a stream after the frames already in its queue. */
  #endSink(sinkId: number): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const sink = this.#sinks.get(sinkId);
      if (sink === undefined) return;
      this.#sinks.delete(sinkId);
      yield* Fiber.interrupt(sink.pingFiber);
      yield* Queue.offer(sink.queue, CLOSE_FRAME);
    });
  }

  #cancelSink(sinkId: number): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const sink = this.#sinks.get(sinkId);
      if (sink === undefined) return;
      this.#sinks.delete(sinkId);
      yield* Fiber.interrupt(sink.pingFiber);
      yield* Fiber.interrupt(sink.drainFiber);
    });
  }

  /** Pings until the time limit, and then ends the stream. The browser connects again by itself. */
  #keepalive(queue: Queue.Queue<string>): Effect.Effect<void> {
    return Effect.gen(function* () {
      for (let tick = 0; tick < KEEPALIVE_TICKS; tick++) {
        yield* Effect.sleep(KEEPALIVE_MS);
        yield* Queue.offer(queue, ": ping\n\n");
      }
      yield* Queue.offer(queue, CLOSE_FRAME);
    });
  }

  #drain(queue: Queue.Queue<string>, controller: ReadableStreamDefaultController<Uint8Array>) {
    return Effect.gen(function* () {
      while (true) {
        const frame = yield* Queue.take(queue);
        if (frame === CLOSE_FRAME) {
          controller.close();
          return;
        }
        controller.enqueue(frameEncoder.encode(frame));
      }
    });
  }
}
