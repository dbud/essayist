import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { migrations } from "@essayist/core/migrations";
import { expect, test } from "vitest";

import { openSqlite } from "./sqlite.ts";

test("openSqlite applies each migration to a file database once", () => {
  const dir = mkdtempSync(join(tmpdir(), "essayist-sqlite-"));
  try {
    const path = join(dir, "test.sqlite");
    openSqlite(path).close();
    const db = openSqlite(path);
    const names = db.prepare("SELECT name FROM d1_migrations ORDER BY id").all();
    db.close();
    expect(names.map((row) => row.name)).toEqual(migrations.map((migration) => migration.name));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("openSqlite waits for a database locked by another process", () => {
  const db = openSqlite(":memory:");
  expect(db.prepare("PRAGMA busy_timeout").get()).toEqual({ timeout: 5_000 });
  db.close();
});
