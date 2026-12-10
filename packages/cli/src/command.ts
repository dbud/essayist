import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Console, Effect, type FileSystem, Schema } from "effect";

/** A failure with a message for the user, such as an unknown pass id. */
export class CommandError extends Schema.TaggedError<CommandError>()("CommandError", {
  message: Schema.String,
}) {}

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
