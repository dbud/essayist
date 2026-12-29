import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { type PipelineListener, type GpuTask, sharedPipeline } from "./shared.ts";

const target = { clearRect() {}, drawImage() {} } as unknown as CanvasRenderingContext2D;
let canvas: EventTarget;
let frames: (() => void)[];

beforeEach(() => {
  frames = [];
  const gl = { getExtension: () => null };
  canvas = Object.assign(new EventTarget(), { width: 0, height: 0, getContext: () => gl });
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const nextFrame = () => {
  for (const frame of frames.splice(0)) frame();
};

/** A pipeline with a setup finished by the test. */
function pipelineWithTask({
  ready = false,
  result = "pipeline",
}: { ready?: boolean; result?: string | null } = {}) {
  const task = { ready, cancelled: 0 };
  const tearDown = vi.fn();
  const pipeline = sharedPipeline(
    (): GpuTask<string> => ({
      isReady: () => task.ready,
      finish: () => result,
      cancel: () => task.cancelled++,
    }),
    tearDown,
  );
  return { task, tearDown, pipeline };
}

const listener = () => ({ lost: vi.fn(), ready: vi.fn() }) satisfies PipelineListener;

test("a pending setup draws nothing until it is ready, then tells every user", () => {
  const { task, pipeline } = pipelineWithTask();
  const [first, second] = [listener(), listener()];
  const handles = [pipeline.acquire(first), pipeline.acquire(second)];
  const draw = vi.fn();

  nextFrame();
  expect(handles[0]?.render(1, 1, draw, target)).toBe(false);
  expect(first.ready).not.toHaveBeenCalled();

  task.ready = true;
  nextFrame();
  expect(first.ready).toHaveBeenCalledTimes(1);
  expect(second.ready).toHaveBeenCalledTimes(1);
  expect(handles[0]?.render(1, 1, draw, target)).toBe(true);
  expect(draw).toHaveBeenCalledTimes(1);
  handles.forEach((handle) => handle?.release());
});

test("a setup ready at once draws at once, without a call to ready", () => {
  const { pipeline } = pipelineWithTask({ ready: true });
  const user = listener();
  const handle = pipeline.acquire(user);
  expect(handle?.render(1, 1, () => {}, target)).toBe(true);
  expect(user.ready).not.toHaveBeenCalled();
  handle?.release();
});

test("the last user to leave cancels a pending setup", () => {
  const { task, tearDown, pipeline } = pipelineWithTask();
  const user = listener();
  pipeline.acquire(user)?.release();
  expect(task.cancelled).toBe(1);

  task.ready = true;
  nextFrame();
  expect(user.ready).not.toHaveBeenCalled();
  expect(tearDown).not.toHaveBeenCalled();
});

test("a context lost during the setup starts it again when restored", () => {
  const { task, pipeline } = pipelineWithTask();
  const user = listener();
  const handle = pipeline.acquire(user);
  canvas.dispatchEvent(new Event("webglcontextlost"));
  expect(user.lost).toHaveBeenCalledTimes(1);

  task.ready = true;
  nextFrame();
  expect(user.ready).not.toHaveBeenCalled();

  canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(user.ready).toHaveBeenCalledTimes(1);
  handle?.release();
});

test("a failed setup keeps its users waiting and turns new ones away", () => {
  const { task, pipeline } = pipelineWithTask({ result: null });
  const user = listener();
  const handle = pipeline.acquire(user);
  task.ready = true;
  nextFrame();
  expect(user.ready).not.toHaveBeenCalled();
  expect(handle?.render(1, 1, () => {}, target)).toBe(false);
  expect(pipeline.acquire(listener())).toBeNull();
  handle?.release();
});
