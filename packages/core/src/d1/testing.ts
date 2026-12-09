import * as D1Client from "@effect/sql-d1/D1Client";
import { Effect, Layer } from "effect";
import * as Reactivity from "effect/reactivity/Reactivity";
import type { SqlClient } from "effect/sql/SqlClient";

import { d1SqliteShim, openSqlite } from "./sqlite.ts";

/** Builds a D1 layer over its own in-memory database, closed when the layer is released. */
export function testLayerD1<S, E>(
  make: (client: D1Client.D1Client & SqlClient) => Layer.Layer<S, E>,
) {
  return Layer.unwrap(
    Effect.gen(function* () {
      const db = yield* Effect.acquireRelease(
        Effect.sync(() => openSqlite(":memory:")),
        (opened) => Effect.sync(() => opened.close()),
      );
      return make(yield* D1Client.make({ db: d1SqliteShim(db) }));
    }),
  ).pipe(Layer.provide(Reactivity.layer));
}
