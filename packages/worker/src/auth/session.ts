/**
 * The site session cookie and the middleware that resolves `auth-user` per request.
 */

import { AuthStore, type User, Workspaces } from "@essayist/core";
import { Option } from "effect";
import type { Context, MiddlewareHandler } from "hono";
import { generateCookie, getCookie } from "hono/cookie";

import { runEffect } from "#/runtime.ts";

import { DEV_SESSION_ID, resolveDevUser } from "./devUser.ts";
import { safeNext } from "./nextUrl.ts";

declare module "hono" {
  interface ContextVariableMap {
    "auth-session-id": string | undefined;
    "auth-user": User | undefined;
  }
}

// The store TTL is the lifetime authority; a cookie without a live session row resolves to no user.
const SESSION_TTL_SECONDS = 90 * 24 * 60 * 60;

/** The cookie name: `__Host-` prefixed on https, plain otherwise. */
export function siteSessionCookieName(url: URL): string {
  return url.protocol === "https:" ? "__Host-site-session" : "site-session";
}

function siteSessionCookie(
  url: URL,
  sessionId: string,
  maxAge: number = SESSION_TTL_SECONDS,
): string {
  return generateCookie(siteSessionCookieName(url), sessionId, {
    path: "/",
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "Lax",
    maxAge: maxAge,
  });
}

/** Redirects to `next` with the cookie of a new session. `next` comes from a form or a cookie,
/** so an
 * unsafe one leads to the home page. */
export function redirectSignedIn(
  c: Context,
  sessionId: string,
  next: FormDataEntryValue | null | undefined,
): Response {
  const response = c.redirect(safeNext(typeof next === "string" ? next : null), 303);
  response.headers.append("Set-Cookie", siteSessionCookie(new URL(c.req.url), sessionId));
  return response;
}

// An empty cookie with a zero age, the standard way to clear one.
export function expiredCookie(url: URL, name: string): string {
  return generateCookie(name, "", {
    path: "/",
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "Lax",
    maxAge: 0,
  });
}

export function readSiteSession(c: Context): string | undefined {
  return getCookie(c, siteSessionCookieName(new URL(c.req.url)));
}

/** The routes that sign in without a resolved session. */
function isAuthRoute(path: string): boolean {
  return path.startsWith("/oauth/") || path === "/login";
}

/**
 * Resolves `auth-user` and `auth-session-id` from the site session cookie when one is present. Does
 * not enforce: routes decide how to treat an anonymous request.
 */
export const resolveSession: MiddlewareHandler = async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (!isAuthRoute(path)) {
    if (import.meta.env.DEV) {
      const devUser = await resolveDevUser(c);
      if (Option.isSome(devUser)) {
        c.set("auth-session-id", DEV_SESSION_ID);
        c.set("auth-user", devUser.value);
        await next();
        return;
      }
    }
    const sessionId = readSiteSession(c);
    if (sessionId !== undefined) {
      const userId = await runEffect(
        c.env,
        AuthStore.use((store) => store.findSessionUserId(sessionId)),
      );
      if (Option.isSome(userId)) {
        const user = await runEffect(
          c.env,
          Workspaces.use((store) => store.findUser(userId.value)),
        );
        if (Option.isSome(user)) {
          c.set("auth-session-id", sessionId);
          c.set("auth-user", user.value);
        }
      }
    }
  }
  await next();
};

/** The melt demo at the root, open in dev so other devices on the network can load it. */
function isPublicInDev(path: string): boolean {
  return import.meta.env.DEV && path === "/";
}

/** Anonymous browser requests redirect to /login with their target
 * preserved. */
export const requireUser: MiddlewareHandler = async (c, next) => {
  const url = new URL(c.req.url);
  if (!isAuthRoute(url.pathname) && !isPublicInDev(url.pathname)) {
    if (c.get("auth-user") === undefined) {
      const redirectTo = `${url.pathname}${url.search}`;
      return c.redirect(`/login?next=${encodeURIComponent(redirectTo)}`, 303);
    }
  }
  await next();
};
