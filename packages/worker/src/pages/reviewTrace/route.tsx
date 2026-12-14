import { Files, loadTrace, ReviewRuns, WorkspaceId, Workspaces } from "@essayist/core";
import { Effect } from "effect";
import { Hono } from "hono";

import { encodeUser } from "#/auth/user.ts";
import { runEffect } from "#/runtime.ts";

import Page from "./page.tsx";

export default new Hono<{ Bindings: Cloudflare.Env }>().get("/:wsId/:runId", async (c) => {
  const user = c.get("auth-user");
  if (user === undefined) return c.redirect("/", 303);
  const { wsId, runId } = c.req.param();
  const allowed = await runEffect(
    c.env,
    Workspaces.use((store) => store.hasAccess(wsId, user.id)),
  );
  if (!allowed) return c.redirect("/", 303);
  const found = await runEffect(
    c.env,
    Effect.provideService(
      Effect.gen(function* () {
        const run = yield* ReviewRuns.use((runs) => runs.getRun(runId));
        const { path } = yield* Files.use((files) => files.getFile(run.fileId));
        const { compiled, trace } = yield* loadTrace(run);
        return { run, path, plan: compiled.plan, trace };
      }),
      WorkspaceId,
      { wsId },
    ).pipe(
      Effect.catchTags({
        ReviewRunMissingError: () => Effect.succeed(undefined),
        FileMissingError: () => Effect.succeed(undefined),
      }),
    ),
  );
  if (found === undefined) return c.text("Review run not found", 404);
  const { run, path, plan, trace } = found;
  return c.render(
    <Page wsId={wsId} path={path} run={run} plan={plan} trace={trace} user={encodeUser(user)} />,
    {
      title: "review trace",
    },
  );
});
