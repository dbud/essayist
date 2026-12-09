import type * as D1Client from "@effect/sql-d1/D1Client";
import { Layer } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

import { layerSqliteAt } from "./sqlite.ts";

/** Provides `layer` with a D1 client over a new in-memory database. */
export function testLayerD1<S, E>(
  layer: Layer.Layer<S, E, D1Client.D1Client | SqlClient>,
): Layer.Layer<S, E> {
  return Layer.provide(layer, layerSqliteAt(":memory:"));
}
