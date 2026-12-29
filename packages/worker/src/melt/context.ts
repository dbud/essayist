import { computed, type ReadonlySignal } from "@preact/signals";

import { enableFloatTargets } from "#/gl/float-targets.ts";
import { sharedPipeline } from "#/gl/shared.ts";

import { loadMultiPassRenderer } from "./multipass.ts";
import type { PackedFrame } from "./pack.ts";
import type { MeltRenderer } from "./renderer.ts";
import { createMeltTargets, type MeltTargets } from "./targets.ts";

export interface MeltContext {
  readonly ready: ReadonlySignal<boolean>;
  /** Renders a frame and copies it into the target, which has to be the size of the frame.
      Returns false unless the context is ready. */
  render(frame: PackedFrame, target: CanvasRenderingContext2D): boolean;
  release(): void;
}

/** What draws in the shared context: the multi-pass renderer and the targets it draws into. */
interface MeltPipeline {
  readonly targets: MeltTargets;
  readonly renderer: MeltRenderer;
}

/** Returns null where the melt can't run. Whether a target is refused depends on its format, not
    its size, so the first, smallest targets tell. */
async function loadMeltPipeline(
  gl: WebGL2RenderingContext,
  abortSignal: AbortSignal,
): Promise<MeltPipeline | null> {
  if (!enableFloatTargets(gl)) return null;
  const targets = createMeltTargets(gl);
  if (![targets.field, targets.edge, targets.fill].every((target) => target.complete)) {
    targets.dispose();
    return null;
  }
  try {
    return { targets, renderer: await loadMultiPassRenderer(gl, targets, abortSignal) };
  } catch (error) {
    targets.dispose();
    throw error;
  }
}

const meltPipeline = sharedPipeline<MeltPipeline>({
  name: "melt",
  load: loadMeltPipeline,
  dispose({ renderer, targets }) {
    renderer.dispose();
    targets.dispose();
  },
});
const ready = computed(() => meltPipeline.state.value.status === "ready");

/** Joins the shared context, or returns null without WebGL2. The groups keep their CSS backgrounds
    unless the context is ready. */
export function acquireMeltContext(): MeltContext | null {
  const handle = meltPipeline.acquire();
  if (handle === null) return null;
  return {
    ready,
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
