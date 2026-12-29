/**
 * A single WebGL2 context shared by the whole page. Browsers allow only a few contexts per page,
 * so every user renders into the bottom-left corner of the canvas of this context and copies the
 * result into its own 2D canvas. Each feature registers a pipeline: the resources it creates in the
 * context, and how to delete them. The context is created for the first user and destroyed when the
 * last one leaves.
 */

/** Work done by the GPU in the background, such as compiling a program. */
export interface GpuTask<T> {
  /** Returns whether the result is ready, without blocking the page. */
  isReady(): boolean;
  /** Returns the result, or null on failure. Blocks the page until the result is ready. */
  finish(): T | null;
  /** Stops the work and deletes its resources. */
  cancel(): void;
}

export interface PipelineListener {
  /**
   * Called when the context is lost. Everything drawn through it is gone, and render returns false
   * until the pipeline is ready again.
   */
  lost(): void;
  /**
   * Called at the end of a pending setup, and when the pipeline is set up again after the context
   * is restored.
   */
  ready(): void;
}

export interface Handle<P> {
  /**
   * Runs `draw` with the context and pipeline on a canvas of at least `width` by `height`, then
   * copies that bottom-left region into `target`. Returns false while the pipeline is being set up
   * and while the context is lost. Other pipelines share the context, so `draw` must set all the
   * state it depends on: framebuffer, viewport, program, blending and scissor.
   */
  render(
    width: number,
    height: number,
    draw: (gl: WebGL2RenderingContext, pipeline: P) => void,
    target: CanvasRenderingContext2D,
  ): boolean;
  /**
   * Runs `work` with the context and pipeline, for example to delete resources the user created.
   * Returns false in the same cases as `render`.
   */
  run(work: (gl: WebGL2RenderingContext, pipeline: P) => void): boolean;
  release(): void;
}

export interface Pipeline<P> {
  /**
   * Joins the shared context. Returns null without WebGL2 and after a failed setup, as a setup is
   * only tried once. If a pending setup fails, `render` keeps returning false.
   */
  acquire(listener: PipelineListener): Handle<P> | null;
}

interface Registered {
  setUp(gl: WebGL2RenderingContext): void;
  tearDown(gl: WebGL2RenderingContext): void;
  lost(): void;
  restored(): void;
}

interface Shared {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  lost: boolean;
  readonly users: Map<Registered, number>;
  readonly dispose: () => void;
}

let shared: Shared | null = null;
let unsupported = false;

function createShared(): Shared | null {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  if (context === null) return null;
  // Assigning to a const keeps the narrowed type inside the handlers below.
  const gl: WebGL2RenderingContext = context;
  const state: Shared = { canvas, gl, lost: false, users: new Map(), dispose };

  function onLost(event: Event) {
    // Without preventDefault the browser never restores the context.
    event.preventDefault();
    state.lost = true;
    for (const user of state.users.keys()) user.lost();
  }

  function onRestored() {
    // A restored context starts without extensions or resources.
    state.lost = false;
    for (const user of state.users.keys()) user.setUp(gl);
    for (const user of state.users.keys()) user.restored();
  }

  function dispose() {
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  return state;
}

function join(user: Registered): Shared | null {
  if (unsupported) return null;
  shared ??= createShared();
  if (shared === null) {
    unsupported = true;
    return null;
  }
  const count = shared.users.get(user) ?? 0;
  // If the context is lost, the pipeline is set up when it is restored.
  if (count === 0 && !shared.lost) user.setUp(shared.gl);
  shared.users.set(user, count + 1);
  return shared;
}

function leave(state: Shared, user: Registered) {
  const count = (state.users.get(user) ?? 1) - 1;
  if (count > 0) {
    state.users.set(user, count);
    return;
  }
  state.users.delete(user);
  if (!state.lost) user.tearDown(state.gl);
  if (state.users.size > 0) return;
  state.dispose();
  if (shared === state) shared = null;
}

/**
 * Registers a pipeline. `startSetup` starts to create its programs and resources, or returns null
 * if it can't run; `tearDown` deletes them. The pipeline is set up when its first user joins and
 * again after the context is restored, and torn down when its last user leaves. A pending setup is
 * checked on every frame.
 */
export function sharedPipeline<P>(
  startSetup: (gl: WebGL2RenderingContext) => GpuTask<P> | null,
  tearDown: (gl: WebGL2RenderingContext, pipeline: P) => void,
): Pipeline<P> {
  let pipeline: P | null = null;
  let setupTask: GpuTask<P> | null = null;
  let failed = false;
  const listeners = new Set<PipelineListener>();

  function finishSetup(task: GpuTask<P> | null) {
    setupTask = null;
    pipeline = task?.finish() ?? null;
    failed = pipeline === null;
  }

  function notifyReady() {
    if (pipeline === null) return;
    for (const listener of listeners) listener.ready();
  }

  function pollSetup(task: GpuTask<P>) {
    requestAnimationFrame(() => {
      // The setup was cancelled, or the context was lost.
      if (setupTask !== task) return;
      if (!task.isReady()) {
        pollSetup(task);
        return;
      }
      finishSetup(task);
      notifyReady();
    });
  }

  const user: Registered = {
    setUp(gl) {
      const task = startSetup(gl);
      if (task === null || task.isReady()) {
        finishSetup(task);
        return;
      }
      setupTask = task;
      pollSetup(task);
    },
    tearDown(gl) {
      setupTask?.cancel();
      setupTask = null;
      if (pipeline !== null) tearDown(gl, pipeline);
      pipeline = null;
    },
    lost() {
      setupTask = null;
      pipeline = null;
      for (const listener of listeners) listener.lost();
    },
    restored: notifyReady,
  };

  return {
    acquire(listener) {
      if (failed) return null;
      const state = join(user);
      if (state === null) return null;
      if (failed) {
        leave(state, user);
        return null;
      }
      listeners.add(listener);
      let released = false;
      return {
        render(width, height, draw, target) {
          if (state.lost || pipeline === null) return false;
          // The canvas only grows, so users of different sizes don't reallocate it every frame.
          if (state.canvas.width < width) state.canvas.width = width;
          if (state.canvas.height < height) state.canvas.height = height;
          draw(state.gl, pipeline);
          // The frame is in the bottom-left corner, but drawImage measures y from the top.
          const top = state.canvas.height - height;
          target.clearRect(0, 0, width, height);
          target.drawImage(state.canvas, 0, top, width, height, 0, 0, width, height);
          return true;
        },
        run(work) {
          if (state.lost || pipeline === null) return false;
          work(state.gl, pipeline);
          return true;
        },
        release() {
          // Releasing twice would remove another user.
          if (released) return;
          released = true;
          listeners.delete(listener);
          leave(state, user);
        },
      };
    },
  };
}
