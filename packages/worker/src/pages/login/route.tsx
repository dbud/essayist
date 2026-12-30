import { Hono } from "hono";

import { safeNext } from "#/auth/nextUrl.ts";
import { env } from "#/env.ts";

import Page from "./page.tsx";

export default new Hono<{ Bindings: Cloudflare.Env }>().get("/", (c) => {
  const next = safeNext(c.req.query("next") ?? null);
  const uninvited = c.req.query("uninvited");
  const { googleClientId } = env(c.env);
  return c.render(<Page googleClientId={googleClientId} next={next} uninvited={uninvited} />, {
    title: "Sign in",
    scripts: ["login"],
    data: { googleClientId, next, uninvited },
  });
});
