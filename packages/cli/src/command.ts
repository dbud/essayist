import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Console, Data, Effect, type FileSystem } from "effect";

/** A failure with a message for the user, such as a missing user. */
export class CommandError extends Data.TaggedError("CommandError")<{ readonly message: string }> {}

export const setFailed = Effect.sync(() => {
  process.exitCode = 1;
});

/** Runs a command. A failure is printed with its message and sets a failing exit code. */
export function runCommand<E extends { readonly message: string }>(
  command: Effect.Effect<void, E, FileSystem.FileSystem>,
): Promise<void> {
  return command.pipe(
    Effect.catch((error) => Effect.andThen(Console.error(error.message), setFailed)),
    Effect.provide(NodeFileSystem.layer),
    Effect.runPromise,
  );
}
