import { Command } from "@cliffy/command";
import { CommandError } from "@essayist/cli";
import { asMessage, pluralize } from "@essayist/core";
import { Console, Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";

import { type DbctlGlobals, runStore } from "#/db.ts";
import { pretty } from "#/utils/pretty.ts";

export const sql = new Command<DbctlGlobals>()
  .description("Run a single SQL statement.")
  .arguments("<statement:string>")
  .action((options, statement: string) =>
    runStore(
      options,
      Effect.gen(function* () {
        const rows = yield* SqlClient.use((client) => client.unsafe(statement)).pipe(
          // the message of a SqlError leaves out the reason
          Effect.mapError(({ reason }) => new CommandError({ message: asMessage(reason.cause) })),
        );
        for (const row of rows) yield* Console.log(pretty(row));
        // footer goes to stderr so piped stdout stays pure JSON
        yield* Console.error(`(${rows.length} ${pluralize(rows.length, "row", "rows")})`);
      }),
    ),
  );
