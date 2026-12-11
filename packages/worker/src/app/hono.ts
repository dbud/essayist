import { Hono } from "hono";

import { oauthRoutes } from "#/auth/routes.ts";
import { requireUser, resolveSession } from "#/auth/session.ts";
import { pages } from "#/pages/index.ts";

import { pageRenderer } from "./render.tsx";

export const webApp = new Hono<{ Bindings: Cloudflare.Env }>()
  .use("*", resolveSession)
  .use("*", requireUser)
  .use("*", pageRenderer)
  .route("/oauth", oauthRoutes);

for (const [path, route] of Object.entries(pages)) {
  webApp.route(path, route);
}
