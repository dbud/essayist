import { Effect } from "effect";

import { asMessage } from "#/errors.ts";

import type { ReviewObserver } from "./types.ts";

/** A crash of the observer is reported, and the run goes on. */
export function tolerate(observer: ReviewObserver): ReviewObserver {
  return {
    onTrace: (event) => logDefect(observer.onTrace(event)),
    onSettled: (run) => logDefect(observer.onSettled(run)),
  };
}

function logDefect<A>(self: Effect.Effect<A>): Effect.Effect<void | A> {
  return self.pipe(
    Effect.withErrorReporting,
    Effect.catchDefect((defect) =>
      Effect.logError("review observer failed", { error: asMessage(defect) }),
    ),
  );
}
