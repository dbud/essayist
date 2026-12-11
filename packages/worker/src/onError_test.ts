import { captureException } from "@sentry/cloudflare";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { beforeEach, expect, test, vi } from "vitest";

import { onError } from "./onError.ts";

vi.mock("@sentry/cloudflare", () => ({ captureException: vi.fn() }));

beforeEach(() => void vi.mocked(captureException).mockClear());

/** Requests a route that throws, in an app nested like the pages and the streams. */
const requestThrowing = async (error: Error) => {
  const routes = new Hono().get("/", () => {
    throw error;
  });
  return await new Hono().onError(onError).route("/nested", routes).request("/nested");
};

test("onError -- reports an error of a route, without showing it", async () => {
  const response = await requestThrowing(new Error("no database"));
  expect([response.status, await response.text()]).toEqual([500, "internal error"]);
  expect(captureException).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "no database" }),
    expect.objectContaining({ level: "error" }),
  );
});

test("onError -- keeps the response of a client error, and does not report it", async () => {
  const response = await requestThrowing(new HTTPException(401, { message: "wrong state" }));
  expect([response.status, await response.text()]).toEqual([401, "wrong state"]);
  expect(captureException).not.toHaveBeenCalled();
});
