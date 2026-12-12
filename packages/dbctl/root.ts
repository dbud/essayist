import { Command, Flag } from "effect/cli";

/** `dbctl` with its shared flags, which its subcommands can read by yielding it. */
export const root = Command.make("dbctl").pipe(
  Command.withDescription("Database management CLI for the Essayist web app."),
  Command.withSharedFlags({
    remote: Flag.Boolean("remote").pipe(
      Flag.withDescription(
        "Use the deployed database instead of the D1 state of the vite dev server.",
      ),
      Flag.withDefault(false),
    ),
  }),
);
