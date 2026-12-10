/** SQLite in place of D1, for tests and local tools. */

import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import type { D1Database } from "@cloudflare/workers-types";
import type * as D1Client from "@effect/sql-d1/D1Client";
import { migrations } from "@essayist/core/migrations";
import { Effect, Layer } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

import { layerD1 } from "./layer.ts";

type MaybeResult<T> = {
  results?: T[];
  error?: unknown;
};

/**
 * A `D1Database` over `db`. Batches run in a transaction and stop at the first failing statement,
 * as in D1. A batch runs synchronously, so concurrent batches do not interleave.
 */
function d1SqliteShim(db: DatabaseSync): D1Database {
  const statement = (sql: string, values: ReadonlyArray<SQLInputValue> = []) => {
    const run = <T>(): MaybeResult<T> => {
      try {
        return { results: db.prepare(sql).all(...values) as T[] };
      } catch (error) {
        return { error };
      }
    };
    return {
      bind: (...next: ReadonlyArray<SQLInputValue>) => statement(sql, next),
      run,
      all: async <T = Record<string, unknown>>(): Promise<MaybeResult<T>> => run<T>(),
      raw: async (): Promise<unknown[][]> => {
        const rows = db.prepare(sql).all(...values);
        return rows.map((row) => Object.values(row as Record<string, unknown>));
      },
    };
  };

  return {
    prepare: (sql: string) => statement(sql),
    batch: async <T = Record<string, unknown>>(
      statements: Array<ReturnType<typeof statement>>,
    ): Promise<MaybeResult<T>[]> => {
      const responses: MaybeResult<T>[] = [];
      db.exec("BEGIN");
      for (const stmt of statements) {
        const response = stmt.run<T>();
        if (response.error !== undefined) {
          db.exec("ROLLBACK");
          responses.push(response);
          return responses;
        }
        responses.push(response);
      }
      db.exec("COMMIT");
      return responses;
    },
  } as unknown as D1Database;
}

/** `layerD1` over a SQLite database. */
export function layerSqlite(db: DatabaseSync): Layer.Layer<D1Client.D1Client | SqlClient> {
  return layerD1(d1SqliteShim(db));
}

/** Opens the database at `path` with `openSqlite`, and closes it when the layer is released. */
export function layerSqliteAt(path: string): Layer.Layer<D1Client.D1Client | SqlClient> {
  return Layer.unwrap(
    Effect.map(
      Effect.acquireRelease(
        Effect.sync(() => openSqlite(path)),
        (db) => Effect.sync(() => db.close()),
      ),
      layerSqlite,
    ),
  );
}

const BUSY_TIMEOUT_MS = 5_000;

/**
 * Opens the database at `path`, a file or `":memory:"`, and applies its missing migrations. Each
 * runs in a transaction and is recorded in `d1_migrations`, in the same layout as wrangler. Queries
 * wait while another process writes.
 */
export function openSqlite(path: string): DatabaseSync {
  const db = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS });
  db.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
  )`);
  const applied = new Set(
    db
      .prepare("SELECT name FROM d1_migrations")
      .all()
      .map((row) => row.name),
  );
  for (const { name, sql } of migrations) {
    if (applied.has(name)) continue;
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return db;
}
