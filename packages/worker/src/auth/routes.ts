/**
 * The Google OAuth routes: `/oauth/google` starts the sign-in and receives the callback (the
 * @hono/oauth-providers middleware redirects entry requests and handles the callback when `code`
 * is present), `/oauth/onetap` exchanges the GIS credential form post, and `/oauth/signout` deletes
 * the session.
 */

import { asMessage, AuthStore, randomId, type SessionTokens, signInUser } from "@essayist/core";
import { googleAuth } from "@hono/oauth-providers/google";
import { Clock, Effect, Option, Result } from "effect";
import { type Context, Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";

import { env } from "#/env.ts";
import { runtime } from "#/runtime.ts";

import { type GoogleIdTokenClaims, verifyGoogleIdToken } from "./googleIdToken.ts";
import { safeNext } from "./nextUrl.ts";
import {
  expiredCookie,
  readSiteSession,
  siteSessionCookie,
  siteSessionCookieName,
} from "./session.ts";
import { refreshTokensForUser } from "./token.ts";

// `drive.file` grants access only to files the user explicitly picks in the app, never their whole
// Drive.
const SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/drive.file"];

// The @hono middleware passes no parameters to the callback, so a short-lived cookie carries the
// post-sign-in redirect target.
const NEXT_COOKIE = "oauth-next";
const NEXT_COOKIE_MAX_AGE = 600;

/** Redirects to the login page, which says that `email` is not invited. */
const notInvited = (c: Context, email: string) =>
  c.redirect(`/login?${new URLSearchParams({ uninvited: email })}`, 303);

const notConfigured = (client_id: string | undefined, client_secret: string | undefined): boolean =>
  client_id === undefined || client_secret === undefined;

export const oauthRoutes = new Hono<{ Bindings: Cloudflare.Env }>()
  .get("/signout", async (c) => {
    const sessionId = readSiteSession(c);
    if (sessionId !== undefined) {
      await runtime(env(c.env)).runPromise(
        AuthStore.use((store) => store.deleteSession(sessionId)),
      );
    }
    const response = c.redirect("/login?signedout=1", 303);
    const url = new URL(c.req.url);
    response.headers.append("Set-Cookie", expiredCookie(url, siteSessionCookieName(url)));
    return response;
  })
  .use("/google", (c, next) => {
    const target = c.req.query("next");
    if (target !== undefined) {
      setCookie(c, NEXT_COOKIE, safeNext(target), {
        path: "/",
        httpOnly: true,
        secure: new URL(c.req.url).protocol === "https:",
        maxAge: NEXT_COOKIE_MAX_AGE,
      });
    }
    return next();
  })
  .use("/google", async (c, next) => {
    const e = env(c.env);
    if (notConfigured(e.googleClientId, e.googleClientSecret)) {
      return c.text(
        "Google sign-in is not configured: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET",
        500,
      );
    }
    return googleAuth({
      client_id: e.googleClientId,
      client_secret: e.googleClientSecret,
      scope: SCOPES,
      access_type: "offline",
      prompt: "consent",
    })(c, next);
  })
  .get("/google", async (c) => {
    // Without `code` the middleware redirects; reaching the handler means a state-validated
    // callback.
    const token = c.get("token");
    const googleUser = c.get("user-google");
    const next = safeNext(getCookie(c, NEXT_COOKIE) ?? null);

    if (token === undefined || googleUser?.email === undefined) {
      return c.text("the Google sign-in callback is missing a token", 500);
    }
    const { email, name, picture } = googleUser;

    const signedIn = await runtime(env(c.env)).runPromise(
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const user = yield* signInUser({ email, name, picture });
        const tokens: SessionTokens = {
          accessToken: token.token,
          tokenType: undefined,
          expiresIn: token.expires_in,
          refreshToken: c.get("refresh-token")?.token,
          expiresAt: now + (token.expires_in ?? 3600) * 1000,
        };
        const id = randomId();
        const auth = yield* AuthStore;
        yield* auth.createSession(id, user.id, tokens);
        if (tokens.refreshToken !== undefined) {
          yield* auth.setRefreshToken(user.id, tokens.refreshToken);
        }
        return id;
      }).pipe(Effect.result),
    );
    if (Result.isFailure(signedIn)) return notInvited(c, signedIn.failure.email);

    const response = c.redirect(next, 303);
    response.headers.append("Set-Cookie", siteSessionCookie(new URL(c.req.url), signedIn.success));
    response.headers.append("Set-Cookie", expiredCookie(new URL(c.req.url), NEXT_COOKIE));
    return response;
  })
  .post("/onetap", async (c) => {
    // The credential form posts from the island are same-origin; reject anything else.
    const origin = c.req.header("origin");
    if (origin !== new URL(c.req.url).origin) {
      return c.text("Cross-origin sign-in rejected", 403);
    }

    const { googleClientId, googleClientSecret } = env(c.env);
    if (googleClientId === undefined || googleClientSecret === undefined) {
      return c.text(
        "Google One Tap is not configured: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET",
        500,
      );
    }

    const form = await c.req.formData();
    const credential = form.get("credential");
    const next = form.get("next");
    if (typeof credential !== "string" || credential === "") {
      return c.text("Missing credential", 400);
    }

    let claims: GoogleIdTokenClaims;
    try {
      claims = await verifyGoogleIdToken(credential, {
        clientId: googleClientId,
      });
    } catch (error) {
      const message = asMessage(error);
      return c.text(`Invalid Google credential: ${message}`, 401);
    }

    const signedIn = await runtime(env(c.env)).runPromise(
      Effect.gen(function* () {
        const user = yield* signInUser({
          email: claims.email,
          name: claims.name,
          picture: claims.picture,
        });
        const tokens = yield* refreshTokensForUser(user.id, googleClientId, googleClientSecret);
        const id = randomId();
        yield* AuthStore.use((auth) =>
          auth.createSession(id, user.id, Option.getOrUndefined(tokens)),
        );
        return id;
      }).pipe(Effect.result),
    );
    if (Result.isFailure(signedIn)) return notInvited(c, signedIn.failure.email);

    const response = c.redirect(safeNext(typeof next === "string" ? next : null), 303);
    const url = new URL(c.req.url);
    response.headers.append("Set-Cookie", siteSessionCookie(url, signedIn.success));
    return response;
  });
