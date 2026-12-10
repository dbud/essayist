import { CommandError, runCommand } from "@essayist/cli";
import { Effect, FileSystem, References } from "effect";

import { type HarnessServices, layerHarness } from "./services.ts";

/** Options shared by all commands, declared on the root command. */
export type HarnessGlobals = {
  folder: string;
};

/** Runs a command over the services of the folder `root`. */
export function runHarness<E extends { readonly message: string }>(
  root: string,
  command: Effect.Effect<void, E, FileSystem.FileSystem | HarnessServices>,
): Promise<void> {
  return runCommand(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const exists = yield* fs.exists(root);
      if (!exists) return yield* new CommandError({ message: `no folder ${root}` });
      yield* Effect.provide(command, layerHarness(root));
    }).pipe(Effect.provideService(References.MinimumLogLevel, "Warn")),
  );
}
