import { Hono } from "hono";

import { apiHandler } from "./api/api.handlers.ts";
import { webApp } from "./app/hono.ts";
import { env } from "./env.ts";
import { onError } from "./onError.ts";
import { streamRoutes } from "./reviews/streamRoutes.ts";
import { scheduled } from "./scheduled.ts";

const app = new Hono<{ Bindings: Cloudflare.Env }>().onError(onError);

app.route("/api/streams", streamRoutes);
app.all("/api/*", (c) => apiHandler(c.req.raw, env(c.env)));
app.route("/", webApp);

export { ReviewRunDriver } from "./reviews/driver.ts";

export default {
  fetch: app.fetch,
  scheduled,
} satisfies ExportedHandler<Cloudflare.Env>;
