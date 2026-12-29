import { enableFloatTargets } from "#/gl/float-targets.ts";
import { type PipelineListener, type GpuTask, sharedPipeline } from "#/gl/shared.ts";

import { startMultiPassRenderer } from "./multipass.ts";
import type { PackedFrame } from "./pack.ts";
import type { MeltRenderer } from "./renderer.ts";
import { createMeltTargets, type MeltTargets } from "./targets.ts";

export interface MeltContext {
  /** Renders a frame and copies it into the target, which has to be the size of the frame.
      Returns false while the pipeline is being set up and while the context is lost. */
  render(frame: PackedFrame, target: CanvasRenderingContext2D): boolean;
  release(): void;
}

/** What draws in the shared context: the multi-pass renderer and the targets it draws into. */
interface Pipeline {
  readonly targets: MeltTargets;
  readonly renderer: MeltRenderer;
}

/** Starts to set up the renderer and its targets, or returns null where they can't run. Whether a
    target is refused depends on its format, not its size, so the first, smallest targets tell. */
function startSetup(gl: WebGL2RenderingContext): GpuTask<Pipeline> | null {
  if (!enableFloatTargets(gl)) return null;
  const targets = createMeltTargets(gl);
  if (![targets.field, targets.edge, targets.fill].every((target) => target.complete)) {
    targets.dispose();
    return null;
  }
  const rendererTask = startMultiPassRenderer(gl, targets);
  return {
    isReady: rendererTask.isReady,
    finish() {
      const renderer = rendererTask.finish();
      if (renderer !== null) return { targets, renderer };
      targets.dispose();
      return null;
    },
    cancel() {
      rendererTask.cancel();
      targets.dispose();
    },
  };
}

const melt = sharedPipeline(startSetup, (_, pipeline) => {
  pipeline.renderer.dispose();
  pipeline.targets.dispose();
});

/** Joins the shared context, or returns null where the melt can't run: without WebGL2, without
    float render targets, or when a target or a shader is refused. Its groups then keep their CSS
    backgrounds, as during the setup. */
export function acquireMeltContext(listener: PipelineListener): MeltContext | null {
  const handle = melt.acquire(listener);
  if (handle === null) return null;
  return {
    render: (frame, target) =>
      handle.render(
        frame.width,
        frame.height,
        (_, pipeline) => pipeline.renderer.draw(frame),
        target,
      ),
    release: () => handle.release(),
  };
}
