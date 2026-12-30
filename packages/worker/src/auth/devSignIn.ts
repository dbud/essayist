import { AuthStore, randomId, Workspaces } from "@essayist/core";
import { Effect, Option } from "effect";
import type { Context } from "hono";

import { runEffect } from "#/runtime.ts";

import { redirectSignedIn } from "./session.ts";

/**
 * Signs in an existing user by email alone, without a password. Google doesn't sign in on a LAN
 * address, so this is how a phone gets into the dev server. Like the override in devUser.ts, it is
 * only used behind an import.meta.env.DEV check, so production bundles carry none of it.
 */
export async function devSignIn(c: Context): Promise<Response> {
  const form = await c.req.formData();
  const email = form.get("email");
  if (typeof email !== "string" || email === "") return c.text("Missing email", 400);

  const sessionId = await runEffect(
    c.env,
    Effect.gen(function* () {
      const user = yield* Workspaces.use((store) => store.findUserByEmail(email));
      if (Option.isNone(user)) return Option.none();
      const id = randomId();
      yield* AuthStore.use((auth) => auth.createSession(id, user.value.id));
      return Option.some(id);
    }),
  );
  if (Option.isNone(sessionId)) return c.text(`There is no user with the email ${email}`, 404);
  return redirectSignedIn(c, sessionId.value, form.get("next"));
}
