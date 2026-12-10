import { runCommand } from "@essayist/cli";
import { Effect, Logger, References } from "effect";

import { type HarnessServices, layerHarness } from "#/services.ts";

/** Options shared by all commands, declared on the root command. */
export type HarnessGlobals = {
  folder: string;
};

/** Runs a command over the harness services. */
export function runHarness<E extends { readonly message: string }>(
  { folder }: HarnessGlobals,
  command: Effect.Effect<void, E, HarnessServices>,
): Promise<void> {
  return runCommand(
    command.pipe(
      Effect.provide(layerHarness(folder)),
      Effect.provide(layerStderrLogger),
      Effect.provideService(References.MinimumLogLevel, "Warn"),
    ),
  );
}

// stdout is reserved for command output and the MCP protocol
const layerStderrLogger = Logger.layer([Logger.withConsoleError(Logger.formatLogFmt)]);
