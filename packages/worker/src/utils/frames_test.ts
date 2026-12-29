import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { framesUntil } from "./frames.ts";

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => setTimeout(frame));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("framesUntil checks the condition on every frame until it is true", async () => {
  const condition = vi.fn(() => condition.mock.calls.length === 3);
  await framesUntil(condition, new AbortController().signal);
  expect(condition).toHaveBeenCalledTimes(3);
});

test("framesUntil rejects when aborted", async () => {
  const controller = new AbortController();
  const waiting = framesUntil(() => false, controller.signal);
  controller.abort();
  await expect(waiting).rejects.toThrow(expect.objectContaining({ name: "AbortError" }));
});
