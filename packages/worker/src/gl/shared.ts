/**
 * A single WebGL2 context shared by the whole page. Browsers allow only a few contexts per page,
 * so every user renders into the bottom-left corner of the canvas of this context and copies the
 * result into its own 2D canvas. Each feature registers a pipeline: the resources it creates in the
 * context, and how to delete them. The context is created for the first user and destroyed when the
 * last one leaves.
 */

import type { ReadonlySignal } from "@preact/signals";

import {
  createResource,
  type Resource,
  type ResourceOptions,
  type ResourceState,
} from "#/signals/resource.ts";

import { grownSide, START_SIZE } from "./surface.ts";

export interface Handle<P> {
  /**
   * Runs `draw` with the context and pipeline on a canvas of at least `width` by `height`, then
   * copies that bottom-left region into `target`. Returns false unless the pipeline is ready.
   * Other pipelines share the context, so `draw` must set all the state it depends on: framebuffer,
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
   * Returns false unless the pipeline is ready.
   */
  run(work: (gl: WebGL2RenderingContext, pipeline: P) => void): boolean;
  release(): void;
}

export interface Pipeline<P> {
  /** Unavailable without WebGL2, after a failed load, and after a lost context until it reloads. */
  readonly state: ReadonlySignal<ResourceState<P>>;
  /** Joins the shared context. Returns null without WebGL2. */
  acquire(): Handle<P> | null;
}

type ContextResource = Resource<WebGL2RenderingContext, unknown>;

interface SharedContext {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  lost: boolean;
  /** The resources in use, with the number of their users. */
  readonly users: Map<ContextResource, number>;
  readonly dispose: () => void;
}

let sharedContext: SharedContext | null = null;
let unsupported = false;

function createSharedContext(): SharedContext | null {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, START_SIZE);
  const context = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  if (context === null) return null;
  // Assigning to a const keeps the narrowed type inside the handlers below.
  const gl: WebGL2RenderingContext = context;
  const shared: SharedContext = { canvas, gl, lost: false, users: new Map(), dispose };

  function onLost(event: Event) {
    // Without preventDefault the browser never restores the context.
    event.preventDefault();
    shared.lost = true;
    for (const resource of shared.users.keys()) resource.markUnavailable();
  }

  function onRestored() {
    // A restored context starts without extensions or resources.
    shared.lost = false;
    for (const resource of shared.users.keys()) resource.load(gl);
  }

  function dispose() {
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  return shared;
}

function join(resource: ContextResource): SharedContext | null {
  if (!unsupported) sharedContext ??= createSharedContext();
  if (sharedContext === null) {
    unsupported = true;
    resource.markUnavailable();
    return null;
  }
  const count = sharedContext.users.get(resource) ?? 0;
  sharedContext.users.set(resource, count + 1);
  if (count > 0) return sharedContext;
  // A lost context loads its resources when it is restored.
  if (sharedContext.lost) resource.markUnavailable();
  else resource.load(sharedContext.gl);
  return sharedContext;
}

function leave(shared: SharedContext, resource: ContextResource) {
  const count = (shared.users.get(resource) ?? 1) - 1;
  if (count > 0) {
    shared.users.set(resource, count);
    return;
  }
  shared.users.delete(resource);
  resource.unload();
  if (shared.users.size > 0) return;
  shared.dispose();
  if (sharedContext === shared) sharedContext = null;
}

/**
 * Registers a pipeline: the programs and resources of a feature in the shared context. It is loaded
 * when its first user joins and again after the context is restored, and unloaded when its last
 * user leaves.
 */
export function sharedPipeline<P>(
  options: ResourceOptions<WebGL2RenderingContext, P>,
): Pipeline<P> {
  const resource = createResource(options);
  return {
    state: resource.state,
    acquire() {
      const shared = join(resource);
      if (shared === null) return null;
      const { canvas, gl } = shared;
      let released = false;

      function run(work: (gl: WebGL2RenderingContext, pipeline: P) => void): boolean {
        const state = resource.state.peek();
        if (state.status !== "ready") return false;
        work(gl, state.value);
        return true;
      }

      return {
        run,
        render: (width, height, draw, target) =>
          run((_, pipeline) => {
            // Setting a side reallocates the canvas, even to the same value.
            if (canvas.width < width) canvas.width = grownSide(canvas.width, width);
            if (canvas.height < height) canvas.height = grownSide(canvas.height, height);
            draw(gl, pipeline);
            // The frame is in the bottom-left corner, but drawImage measures y from the top.
            const top = canvas.height - height;
            target.clearRect(0, 0, width, height);
            target.drawImage(canvas, 0, top, width, height, 0, 0, width, height);
          }),
        release() {
          // Releasing twice would remove another user.
          if (released) return;
          released = true;
          leave(shared, resource);
        },
      };
    },
  };
}
