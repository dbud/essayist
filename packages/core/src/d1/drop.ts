import * as D1Client from "@effect/sql-d1/D1Client";
import { Effect } from "effect";

/** Drops every table in a single batch. The tables of D1 itself, named `_cf_*`, stay. */
export const dropTables = Effect.fn("dropTables")(function* () {
  const client = yield* D1Client.D1Client;
  // newest first, so that a table goes before the tables it references
  const tables = yield* client<{ name: string }>`SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
    ORDER BY rowid DESC`;
  if (tables.length === 0) return;
  yield* client.batch(tables.map(({ name }) => client`DROP TABLE ${client(name)}`));
});
