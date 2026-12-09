import { readFileSync, writeFileSync } from "node:fs";

import { asMessage } from "@essayist/core";
import { Console, Data, Effect } from "effect";

/** A failure with a message for the user, such as a missing file. */
export class CommandError extends Data.TaggedError("CommandError")<{ readonly message: string }> {}

export const setFailed = Effect.sync(() => {
  process.exitCode = 1;
});

/** Runs a command. A failure is printed with its message and sets a failing exit code. */
export function runCommand<E extends { readonly message: string }>(
  command: Effect.Effect<void, E>,
): Promise<void> {
  return command.pipe(
    Effect.catch((error) => Effect.andThen(Console.error(error.message), setFailed)),
    Effect.runPromise,
  );
}

export const readText = (path: string): Effect.Effect<string, CommandError> =>
  Effect.try({
    try: () => readFileSync(path, "utf8"),
    catch: (cause) => new CommandError({ message: `cannot read ${path}: ${asMessage(cause)}` }),
  });

export const writeText = (path: string, text: string): Effect.Effect<void, CommandError> =>
  Effect.try({
    try: () => writeFileSync(path, text),
    catch: (cause) => new CommandError({ message: `cannot write ${path}: ${asMessage(cause)}` }),
  });
