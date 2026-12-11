import { pluralize } from "@essayist/core";
import { Console, Effect } from "effect";
import { Command } from "effect/cli";
import { SqlClient } from "effect/sql/SqlClient";

export const listUsers = Command.make(
  "list-users",
  {},
  Effect.fn("list-users")(function* () {
    const sql = yield* SqlClient;
    const users = yield* sql<{ id: string; email: string; role: string }>`
      SELECT id, email, role FROM users ORDER BY createdAt`;
    for (const user of users) {
      yield* Console.log(`${user.id}  ${user.email.padEnd(24)}  role=${user.role}`);
    }
    yield* Console.error(`(${users.length} ${pluralize(users.length, "user", "users")})`);
  }),
).pipe(Command.withDescription("List users."));
