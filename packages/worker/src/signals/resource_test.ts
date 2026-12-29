import { afterEach, expect, test, vi } from "vitest";

import { reportError } from "#/utils/reportError.ts";

import { createResource } from "./resource.ts";

vi.mock("#/utils/reportError.ts", () => ({ reportError: vi.fn() }));

afterEach(() => {
  vi.clearAllMocks();
});

const settled = () => new Promise((resolve) => setTimeout(resolve));

/** A resource with its loads finished by the test, in the order they started. */
function manualResource() {
  const loads: PromiseWithResolvers<string | null>[] = [];
  const dispose = vi.fn();
  const resource = createResource<string, string>({
    name: "test",
    load() {
      const load = Promise.withResolvers<string | null>();
      loads.push(load);
      return load.promise;
    },
    dispose,
  });
  const statuses: string[] = [];
  resource.state.subscribe(({ status }) => statuses.push(status));
  return { resource, loads, dispose, statuses };
}

test("a resource is loading until its value is ready, and disposes of it when unloaded", async () => {
  const { resource, loads, dispose, statuses } = manualResource();
  resource.load("input");
  loads[0].resolve("value");
  await settled();
  expect(resource.state.value).toEqual({ status: "ready", value: "value" });

  resource.unload();
  expect(dispose).toHaveBeenCalledExactlyOnceWith("value", "input");
  expect(statuses).toEqual(["loading", "ready", "loading"]);
});

test("a failed load is reported, an unsupported value is not", async () => {
  const { resource, loads, statuses } = manualResource();
  resource.load("input");
  loads[0].resolve(null);
  await settled();
  expect(statuses).toEqual(["loading", "unavailable"]);
  expect(reportError).not.toHaveBeenCalled();

  const error = new Error("broken");
  resource.load("input");
  loads[1].reject(error);
  await settled();
  expect(resource.state.value.status).toBe("unavailable");
  expect(reportError).toHaveBeenCalledExactlyOnceWith(error, "test");
});

test("a lost value is not disposed of, and is unavailable until it is loaded again", async () => {
  const { resource, loads, dispose, statuses } = manualResource();
  resource.load("input");
  loads[0].resolve("first");
  await settled();
  resource.markUnavailable();
  resource.load("input");
  loads[1].resolve("second");
  await settled();
  expect(statuses).toEqual(["loading", "ready", "unavailable", "ready"]);
  expect(dispose).not.toHaveBeenCalled();
});

test("a value loaded after an abort is disposed of and never shown", async () => {
  const { resource, loads, dispose, statuses } = manualResource();
  resource.load("input");
  resource.unload();
  loads[0].resolve("late");
  await settled();
  expect(statuses).toEqual(["loading"]);
  expect(dispose).toHaveBeenCalledExactlyOnceWith("late", "input");
});
