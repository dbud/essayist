import { asMessage } from "@essayist/core";
import { captureException } from "@sentry/cloudflare";
import { Effect } from "effect";
import { Hono } from "hono";

import { oauthRoutes } from "#/auth/routes.ts";
import { requireUser, resolveSession } from "#/auth/session.ts";
import { logLayer } from "#/log.ts";
import { pages } from "#/pages/index.ts";

import { pageRenderer } from "./render.tsx";

export const webApp = new Hono<{ Bindings: Cloudflare.Env }>()
  .onError((error, c) => {
    Effect.runFork(
      Effect.logError("page handler failed", {
        message: asMessage(error),
      }).pipe(Effect.provide(logLayer)),
    );
    captureException(error);
    return c.text("internal error", 500);
  })
  .use("*", resolveSession)
  .use("*", requireUser)
  .use("*", pageRenderer)
  .route("/oauth", oauthRoutes);

for (const [path, route] of Object.entries(pages)) {
  webApp.route(path, route);
}
