import { CommandError } from "@essayist/cli";
import { asMessage, dropTables } from "@essayist/core";
import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { workerDir } from "#/db.ts";
import { root } from "#/root.ts";

export const reset = Command.make(
  "reset",
  {
    yes: Flag.Boolean("yes").pipe(
      Flag.withDescription("Confirm a reset of the deployed database."),
      Flag.withDefault(false),
    ),
  },
  Effect.fn("reset")(function* ({ yes }) {
    const { remote } = yield* root;
    if (remote && !yes) {
      return yield* new CommandError({
        message: "this drops every table of the deployed database; add --yes to go ahead",
      });
    }
    yield* dropTables().pipe(
      // the message of a SqlError leaves out the reason
      Effect.mapError(({ reason }) => new CommandError({ message: asMessage(reason.cause) })),
    );
    const applied = yield* ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
      spawner.exitCode(
        ChildProcess.make(
          "pnpm",
          [
            "exec",
            "wrangler",
            "d1",
            "migrations",
            "apply",
            "essayist-db",
            remote ? "--remote" : "--local",
          ],
          // without a terminal, wrangler applies them without asking
          { cwd: workerDir, stdin: "ignore", stdout: "inherit", stderr: "inherit" },
        ),
      ),
    );
    if (applied !== 0)
      return yield* new CommandError({ message: "wrangler could not apply the migrations" });
    yield* Console.log(
      `recreated the database; add the review config, your user and the demo with: pnpm dbctl seed${remote ? " --remote" : ""}`,
    );
  }),
).pipe(Command.withDescription("Drop every table and apply the migrations again."));
