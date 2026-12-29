import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { sharedPipeline } from "./shared.ts";

const target = { clearRect() {}, drawImage() {} } as unknown as CanvasRenderingContext2D;
let canvas: EventTarget;

beforeEach(() => {
  const gl = { getExtension: () => null };
  canvas = Object.assign(new EventTarget(), { width: 0, height: 0, getContext: () => gl });
  vi.stubGlobal("document", { createElement: () => canvas });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const settled = () => new Promise((resolve) => setTimeout(resolve));

function fakePipeline() {
  const load = vi.fn(() => Promise.resolve("pipeline"));
  const dispose = vi.fn();
  return { load, dispose, pipeline: sharedPipeline<string>({ name: "test", load, dispose }) };
}

test("a pipeline draws only once it is loaded", async () => {
  const { pipeline } = fakePipeline();
  const handle = pipeline.acquire();
  const draw = vi.fn();
  expect(handle?.render(1, 1, draw, target)).toBe(false);
  expect(draw).not.toHaveBeenCalled();

  await settled();
  expect(handle?.render(1, 1, draw, target)).toBe(true);
  expect(draw).toHaveBeenCalledExactlyOnceWith(expect.anything(), "pipeline");
  handle?.release();
});

test("users share a pipeline, unloaded when the last of them leaves", async () => {
  const { load, dispose, pipeline } = fakePipeline();
  const [first, second] = [pipeline.acquire(), pipeline.acquire()];
  await settled();
  expect(load).toHaveBeenCalledTimes(1);

  first?.release();
  first?.release();
  expect(dispose).not.toHaveBeenCalled();
  second?.release();
  expect(dispose).toHaveBeenCalledTimes(1);
});

test("a lost context makes its pipelines unavailable until it is restored", async () => {
  const { load, pipeline } = fakePipeline();
  const handle = pipeline.acquire();
  await settled();
  canvas.dispatchEvent(new Event("webglcontextlost"));
  expect(pipeline.state.value.status).toBe("unavailable");
  expect(handle?.render(1, 1, () => {}, target)).toBe(false);

  canvas.dispatchEvent(new Event("webglcontextrestored"));
  await settled();
  expect(load).toHaveBeenCalledTimes(2);
  expect(handle?.render(1, 1, () => {}, target)).toBe(true);
  handle?.release();
});

test("a pipeline is unavailable without WebGL2", async () => {
  vi.resetModules();
  const fresh = await import("./shared.ts");
  Object.assign(canvas, { getContext: () => null });
  const pipeline = fresh.sharedPipeline<string>({
    name: "test",
    load: () => Promise.resolve("pipeline"),
    dispose() {},
  });
  expect(pipeline.acquire()).toBeNull();
  expect(pipeline.state.value.status).toBe("unavailable");
});
