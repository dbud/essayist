import { runCommand } from "@essayist/cli";
import { Effect, References } from "effect";

import { type HarnessServices, layerHarness } from "./services.ts";

/** Options shared by all commands, declared on the root command. */
export type HarnessGlobals = {
  folder: string;
};

/** Runs a command over the services of the folder `root`. */
export function runHarness<E extends { readonly message: string }>(
  root: string,
  command: Effect.Effect<void, E, HarnessServices>,
): Promise<void> {
  return runCommand(
    command.pipe(
      Effect.provide(layerHarness(root)),
      Effect.provideService(References.MinimumLogLevel, "Warn"),
    ),
  );
}
