import { ReviewRuns, Workspaces, WorkspaceId } from "@essayist/core";
import { Effect } from "effect";
import { Hono } from "hono";

import { requireUser, resolveSession } from "#/auth/session.ts";
import { env } from "#/env.ts";
import { runEffect } from "#/runtime.ts";

export const streamRoutes = new Hono<{ Bindings: Cloudflare.Env }>()
  .use("*", resolveSession)
  .use("*", requireUser)
  .get("/review-runs/:wsId/:runId", async (c) => {
    const user = c.get("auth-user");
    if (user === undefined) return c.redirect("/", 303);
    const { wsId, runId } = c.req.param();
    const e = env(c.env);

    const allowed = await runEffect(
      c.env,
      Workspaces.use((store) => store.hasAccess(wsId, user.id)),
    );
    if (!allowed) return c.text("forbidden", 403);

    const run = await runEffect(
      c.env,
      ReviewRuns.use((store) => store.getRun(runId)).pipe(
        Effect.provideService(WorkspaceId, { wsId }),
        Effect.catchTag("ReviewRunMissingError", () => Effect.succeed(undefined)),
      ),
    );
    if (run === undefined) return c.text("Review run not found", 404);

    const body = await e.runDriver.getByName(runId).stream({ wsId, runId });
    return new Response(body, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
      },
    });
  });
