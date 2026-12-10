import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import * as NodeRuntime from "@effect/platform-node-shared/NodeRuntime";
import { Console, Effect, type FileSystem, Schema } from "effect";

/** A failure with a message for the user, such as an unknown pass id. */
export class CommandError extends Schema.TaggedError<CommandError>()("CommandError", {
  message: Schema.String,
}) {}

export const setFailed = Effect.sync(() => {
  process.exitCode = 1;
});

/**
 * Runs a command as the main program. A failure is printed with its message and sets a failing exit
 * code. `SIGINT` and `SIGTERM` interrupt the command, so its child processes are stopped too.
 */
export function runCommand<E extends { readonly message: string }>(
  command: Effect.Effect<void, E, FileSystem.FileSystem>,
): void {
  command.pipe(
    Effect.catch((error) => Effect.andThen(Console.error(error.message), setFailed)),
    Effect.provide(NodeFileSystem.layer),
    NodeRuntime.runMain,
  );
}
