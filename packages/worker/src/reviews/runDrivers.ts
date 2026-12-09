import { RunDrivers } from "@essayist/core";
import { Effect, Layer } from "effect";

/** Drives each run in a Durable Object of its own. */
export function layerRunDrivers(runDriver: Cloudflare.Env["RUN_DRIVER"]): Layer.Layer<RunDrivers> {
  return Layer.succeed(RunDrivers, {
    wake: (ref) =>
      Effect.tryPromise({
        try: () => runDriver.getByName(ref.runId).wake(ref),
        catch: (cause) => cause,
      }).pipe(Effect.orDie),
  });
}
