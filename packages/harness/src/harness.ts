import { Console, Effect, References } from "effect";

import { type HarnessServices, layerHarness } from "./services.ts";

/** Options shared by all commands, declared on the root command. */
export type HarnessGlobals = {
  folder: string;
};

export const setFailed = Effect.sync(() => {
  process.exitCode = 1;
});

/**
 * Runs a command over the services of the folder `root`. A failure is printed with its message and
 * sets a failing exit code.
 */
export function runHarness<E extends { readonly message: string }>(
  root: string,
  command: Effect.Effect<void, E, HarnessServices>,
): Promise<void> {
  return command.pipe(
    Effect.catch((error) => Effect.andThen(Console.error(error.message), setFailed)),
    Effect.provide(layerHarness(root)),
    Effect.provideService(References.MinimumLogLevel, "Warn"),
    Effect.runPromise,
  );
}
