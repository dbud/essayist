import { Command } from "@cliffy/command";
import { pluralize } from "@essayist/core";
import { Console, Effect } from "effect";
import { SqlClient } from "effect/sql/SqlClient";

import { type DbctlGlobals, runStore } from "#/db.ts";

export const listUsers = new Command<DbctlGlobals>().description("List users.").action((options) =>
  runStore(
    options,
    Effect.gen(function* () {
      const sql = yield* SqlClient;
      const users = yield* sql<{ id: string; email: string; role: string }>`
        SELECT id, email, role FROM users ORDER BY createdAt`;
      for (const user of users) {
        yield* Console.log(`${user.id}  ${user.email.padEnd(24)}  role=${user.role}`);
      }
      yield* Console.error(`(${users.length} ${pluralize(users.length, "user", "users")})`);
    }),
  ),
);
