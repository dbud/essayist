import { layer } from "@effect/vitest";
import { assertEquals } from "@std/assert";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql/SqlClient";

import { dropTables } from "./drop.ts";
import { testLayerD1 } from "./testing.ts";

layer(testLayerD1(Layer.empty), { buildPerTest: true })((it) => {
  it.effect("dropTables -- drops every table, in an order the foreign keys allow", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient;
      // D1 enforces foreign keys, and the stand-in only when asked to
      yield* sql`PRAGMA foreign_keys = ON`;
      const user = { id: "u1", email: "ann@example.com", createdAt: "2026-01-01T00:00:00.000Z" };
      yield* sql`INSERT INTO users ${sql.insert(user)}`;
      yield* sql`INSERT INTO workspaces ${sql.insert({ id: "w1", name: "Notes", createdBy: "u1", createdAt: user.createdAt })}`;

      yield* dropTables();

      const left =
        yield* sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`;
      assertEquals(left, []);
    }),
  );
});
