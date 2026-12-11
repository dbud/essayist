import { Effect } from "effect";
import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";

import { logLayer } from "./log.ts";
import { layerSentry } from "./sentry.ts";

/**
 * Answers a request whose route threw. A client error thrown by Hono, such as a sign-in that does
 * not match, keeps its response. Any other error is logged and reported.
 */
export const onError: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException && error.status < 500) return error.getResponse();
  Effect.die(error).pipe(
    Effect.withErrorReporting,
    Effect.catchCause((cause) => Effect.logError("request failed", cause)),
    Effect.provide([logLayer, layerSentry]),
    Effect.runSync,
  );
  return c.text("internal error", 500);
};
