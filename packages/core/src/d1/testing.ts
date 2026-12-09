import type * as D1Client from "@effect/sql-d1/D1Client";
import { Effect, Layer } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

import { layerD1 } from "./layer.ts";
import { d1SqliteShim, openSqlite } from "./sqlite.ts";

/** Provides `layer` with a D1 client over its own in-memory database, closed when released. */
export function testLayerD1<S, E>(
  layer: Layer.Layer<S, E, D1Client.D1Client | SqlClient>,
): Layer.Layer<S, E> {
  const client = Layer.unwrap(
    Effect.map(
      Effect.acquireRelease(
        Effect.sync(() => openSqlite(":memory:")),
        (db) => Effect.sync(() => db.close()),
      ),
      (db) => layerD1(d1SqliteShim(db)),
    ),
  );
  return Layer.provide(layer, client);
}
