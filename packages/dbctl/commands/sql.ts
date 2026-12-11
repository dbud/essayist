import { CommandError } from "@essayist/cli";
import { asMessage, pluralize } from "@essayist/core";
import { Console, Effect } from "effect";
import { Argument, Command } from "effect/cli";
import { SqlClient } from "effect/sql/SqlClient";

import { pretty } from "#/utils/pretty.ts";

export const sql = Command.make(
  "sql",
  { statement: Argument.String("statement") },
  Effect.fn("sql")(function* ({ statement }) {
    const rows = yield* SqlClient.use((client) => client.unsafe(statement)).pipe(
      // the message of a SqlError leaves out the reason
      Effect.mapError(({ reason }) => new CommandError({ message: asMessage(reason.cause) })),
    );
    for (const row of rows) yield* Console.log(pretty(row));
    // the count goes to stderr, so that piped output is only JSON
    yield* Console.error(`(${rows.length} ${pluralize(rows.length, "row", "rows")})`);
  }),
).pipe(Command.withDescription("Run a single SQL statement."));
