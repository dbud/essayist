import { captureException } from "@sentry/browser";
import { afterEach, expect, test, vi } from "vitest";

import { reportError } from "./reportError.ts";

vi.mock("@sentry/browser", () => ({ captureException: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(captureException).mockClear();
});

test("reportError -- sends the error to Sentry with its feature, and to the console", async () => {
  vi.stubEnv("SSR", false);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new Error("no sanitizer");

  reportError(error, "paste");
  await vi.waitFor(() => expect(captureException).toHaveBeenCalled());

  expect(captureException).toHaveBeenCalledExactlyOnceWith(error, { tags: { feature: "paste" } });
  expect(log).toHaveBeenCalledWith("[paste]", error);
});

test("reportError -- leaves Sentry alone on the server", () => {
  vi.stubEnv("SSR", true);
  vi.spyOn(console, "error").mockImplementation(() => {});

  reportError(new Error("no sanitizer"), "paste");

  expect(captureException).not.toHaveBeenCalled();
});
