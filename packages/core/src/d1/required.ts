/** Shared by the D1 layers for their single-row queries. */

import { Cause, Effect } from "effect";

/**
 * The row of a query that expects exactly one: no row fails with the given error, and any other
 * failure is a defect, as storage failures are everywhere.
 */
export const required = <A, R, F>(
  query: Effect.Effect<A, unknown, R>,
  missing: () => F,
): Effect.Effect<A, F, R> =>
  Effect.catch(query, (error) =>
    Cause.isNoSuchElementError(error) ? Effect.fail(missing()) : Effect.die(error),
  );
