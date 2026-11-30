/**
 * A single WebGL2 context shared by the whole page. Browsers allow only a few contexts per page,
 * so every user renders into the bottom-left corner of the canvas of this context and copies the
 * result into its own 2D canvas. Each feature registers a pipeline: the resources it creates in the
 * context, and how to delete them. The context is created for the first user and destroyed when the
 * last one leaves.
 */

export interface LossListener {
  /**
   * Called when the context is lost. Everything drawn through it is gone, and render returns false
   * until it is restored.
   */
  lost(): void;
  /** Called when the context is restored and the pipeline has been set up again. */
  restored(): void;
}

export interface Handle<P> {
  /**
   * Runs `draw` with the context and pipeline on a canvas of at least `width` by `height`, then
   * copies that bottom-left region into `target`. Returns false while the context is lost. Other
   * pipelines share the context, so `draw` must set all the state it depends on: framebuffer,
   * viewport, program, blending and scissor.
   */
  render(
    width: number,
    height: number,
    draw: (gl: WebGL2RenderingContext, pipeline: P) => void,
    target: CanvasRenderingContext2D,
  ): boolean;
  /**
   * Runs `work` with the context and pipeline, for example to delete resources the user created.
   * Returns false while the context is lost, since those resources are already gone.
   */
  run(work: (gl: WebGL2RenderingContext, pipeline: P) => void): boolean;
  release(): void;
}

export interface Pipeline<P> {
  /**
   * Joins the shared context. Returns null if the pipeline can't run: without WebGL2, or when its
   * setup fails. A failed setup is not retried.
   */
  acquire(listener: LossListener): Handle<P> | null;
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
 * Registers a pipeline. `setUp` creates its programs and resources, or returns null if it can't
 * run; `tearDown` deletes them. The pipeline is set up when its first user joins and again after
 * the context is restored, and torn down when its last user leaves.
 */
export function sharedPipeline<P>(
  setUp: (gl: WebGL2RenderingContext) => P | null,
  tearDown: (gl: WebGL2RenderingContext, pipeline: P) => void,
): Pipeline<P> {
  let pipeline: P | null = null;
  let failed = false;
  const listeners = new Set<LossListener>();
  const user: Registered = {
    setUp(gl) {
      pipeline = setUp(gl);
      if (pipeline === null) failed = true;
    },
    tearDown(gl) {
      if (pipeline !== null) tearDown(gl, pipeline);
      pipeline = null;
    },
    lost() {
      pipeline = null;
      for (const listener of listeners) listener.lost();
    },
    restored() {
      if (pipeline === null) return;
      for (const listener of listeners) listener.restored();
    },
  };

  return {
    acquire(listener) {
      if (failed) return null;
      const state = join(user);
      if (state === null) return null;
      if (pipeline === null && !state.lost) {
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
