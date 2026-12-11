import { captureException } from "@sentry/cloudflare";
import { Effect } from "effect";
import { beforeEach, expect, test, vi } from "vitest";

import { ApiConflict, ApiFailure } from "./api/errors.ts";
import { layerSentry } from "./sentry.ts";

vi.mock("@sentry/cloudflare", () => ({ captureException: vi.fn() }));

beforeEach(() => void vi.mocked(captureException).mockClear());

const report = (failing: Effect.Effect<unknown, unknown>) =>
  Effect.runPromiseExit(
    failing.pipe(
      Effect.withErrorReporting,
      Effect.annotateLogs({ runId: "r1" }),
      Effect.provide(layerSentry),
    ),
  );

test("layerSentry -- sends a crash as an error, tagged with the log annotations", async () => {
  await report(Effect.die(new Error("no database")));
  expect(captureException).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "no database" }),
    { level: "error", tags: { runId: "r1" } },
  );
});

test("layerSentry -- sends a server error of the api, but not a client error", async () => {
  await report(Effect.fail(new ApiConflict({ message: "already reviewing" })));
  expect(captureException).not.toHaveBeenCalled();
  await report(Effect.fail(new ApiFailure({ message: "no active pass" })));
  expect(captureException).toHaveBeenCalledOnce();
});

test("layerSentry -- an interruption is not an error", async () => {
  await report(Effect.interrupt);
  expect(captureException).not.toHaveBeenCalled();
});
