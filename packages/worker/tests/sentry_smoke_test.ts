import { captureException } from "@sentry/cloudflare";
import { env } from "cloudflare:workers";
import { expect, test, vi } from "vitest";

import { apiHandler } from "#/api/api.handlers.ts";
import { siteSessionCookieName } from "#/auth/session.ts";
import { env as makeEnv } from "#/env.ts";

vi.mock("@sentry/cloudflare", () => ({ captureException: vi.fn() }));

test("a crash in the api is reported to Sentry once", async () => {
  // the database has no tables, so reading the session crashes
  const url = new URL("https://essayist.invalid/api/workspaces");
  const headers = { cookie: `${siteSessionCookieName(url)}=s1` };
  const response = await apiHandler(new Request(url, { headers }), makeEnv(env));

  expect(response.status).toBe(500);
  expect(captureException).toHaveBeenCalledOnce();
});
