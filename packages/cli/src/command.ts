import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Console, Effect, Layer, Logger, References, Runtime, Schema, Stdio } from "effect";
import { CliError, type Command } from "effect/cli";

/** A failure with a message for the user, such as an unknown pass id. */
export class CommandError extends Schema.TaggedError<CommandError>()("CommandError", {
  message: Schema.String,
}) {}

/**
 * Runs the effect of `Command.run` as the main program. A failure is printed with its message and
 * sets a failing exit code. `SIGINT` and `SIGTERM` interrupt the command and release its resources.
 */
export const runMain = <E extends { readonly message: string }>(
  program: Effect.Effect<void, E, Command.Environment>,
) =>
  program.pipe(
    Effect.updateService(Stdio.Stdio, helpByDefault),
    // errors in the arguments are already printed, with the help
    Effect.tapError((error) =>
      CliError.isCliError(error) ? Effect.void : Console.error(error.message),
    ),
    Effect.tapDefect((defect) => Console.error(defect)),
    Effect.provide([NodeServices.layer, layerStderrLogs]),
    // its own report of a crash goes to stdout
    NodeRuntime.runMain({ disableErrorReporting: true, teardown }),
  );

/** Sets the exit code and lets the process end by itself, since `process.exit` cuts off output that
 * a pipe has not read yet. */
const teardown: Runtime.Teardown = (exit) =>
  Runtime.defaultTeardown(exit, (code) => {
    process.exitCode = code;
  });

/** Shows the help when there are no arguments. Left to itself, a command first builds the services
 * of its subcommands. */
const helpByDefault = (stdio: Stdio.Stdio) =>
  Stdio.make({
    ...stdio,
    args: Effect.map(stdio.args, (args) => (args.length === 0 ? ["--help"] : args)),
  });

/** Logs to stderr, since stdout is for the output of commands. `--log-level` changes the level. */
const layerStderrLogs = Layer.merge(
  Logger.layer([Logger.withConsoleError(Logger.formatLogFmt)]),
  Layer.succeed(References.MinimumLogLevel, "Warn"),
);
