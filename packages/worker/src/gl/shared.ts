/**
 * A single WebGL2 context for the whole page. A page gets a few contexts at most, so every user
 * renders through this one into the lower left corner of its canvas, and copies the result into a
 * 2D canvas of its own. Each kind of user registers a pipeline: what it sets up in the context, and
 * how to take it down. The context goes when the last user leaves, and comes back with the next.
 */

export interface LossListener {
  /** The context is lost: what was drawn through it is gone, and render returns false. */
  lost(): void;
  /** The context and the pipeline are back, set up afresh. */
  restored(): void;
}

export interface Handle<P> {
  /**
   * Runs draw with the context and the pipeline, on a canvas at least width by height, then
   * copies that lower left corner of it into the target. Returns false while the context is lost.
   * Other pipelines draw in the same context, so draw sets every piece of state it relies on: the
   * framebuffer, viewport, program, blending and scissor.
   */
  render(
    width: number,
    height: number,
    draw: (gl: WebGL2RenderingContext, pipeline: P) => void,
    target: CanvasRenderingContext2D,
  ): boolean;
  release(): void;
}

export interface Pipeline<P> {
  /**
   * Joins the context, or returns null where the pipeline can't run: without WebGL2, or when its
   * set up fails. A set up that fails once isn't tried again.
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
  // narrowed here, so the handlers below see it as a context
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
  // while the context is lost, its restore sets the pipeline up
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
 * Registers a pipeline: setUp makes its programs and resources in the context, or returns null
 * where it can't run, and tearDown deletes them. It is set up when its first user joins, again
 * after the context is restored, and taken down when its last user leaves.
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
          // The canvas only grows, so users of different sizes don't reallocate it on every frame.
          if (state.canvas.width < width) state.canvas.width = width;
          if (state.canvas.height < height) state.canvas.height = height;
          draw(state.gl, pipeline);
          // The frame sits in the lower left corner, and drawImage counts from the top.
          const top = state.canvas.height - height;
          target.clearRect(0, 0, width, height);
          target.drawImage(state.canvas, 0, top, width, height, 0, 0, width, height);
          return true;
        },
        release() {
          // a second release would count another user out
          if (released) return;
          released = true;
          listeners.delete(listener);
          leave(state, user);
        },
      };
    },
  };
}
