import { RunDrivers } from "@essayist/core";
import { exports } from "cloudflare:workers";
import { Effect, Layer } from "effect";

/** Drives each run in a Durable Object of its own. */
export const layerRunDrivers: Layer.Layer<RunDrivers> = Layer.succeed(RunDrivers, {
  wake: (ref) =>
    Effect.tryPromise({
      try: () => exports.ReviewRunDriver.getByName(ref.runId).wake(ref),
      catch: (cause) => cause,
    }).pipe(Effect.orDie),
});
