import type { Ductus } from "@essayist/quill/types";

import { createInk, type InkFrame, type InkLook } from "./ink/ink.ts";
import { inkPipeline } from "./ink/pipeline.ts";
import { paintFlat, reached, type Stamps } from "./stamps.ts";

/** A ductus drawn on a canvas up to a given moment of the writing. */
export interface Writing {
  /** Draws the writing at `time` in milliseconds. Moving forward only draws what is new. */
  show(time: number): void;
  /** Redraws the current moment after the canvas changes size. */
  resize(): void;
  release(): void;
}

/** The CSS colour of an element as RGB from 0 to 1, whatever format CSS returns it in. */
function colourOf(element: HTMLElement): [number, number, number] {
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return [0, 0, 0];
  probe.fillStyle = getComputedStyle(element).color;
  probe.fillRect(0, 0, 1, 1);
  const [red, green, blue] = probe.getImageData(0, 0, 1, 1).data;
  return [red / 255, green / 255, blue / 255];
}

/**
 * The box the canvas covers, in font units: the box around the letters with room on every side for
 * the ink that spreads past them. The blur reaches two sigma along each axis.
 */
export function canvasBox(ductus: Ductus, look: InkLook): [number, number, number, number] {
  const [left, top, width, height] = ductus.viewBox.split(" ").map(Number);
  const margin = 2 * look.spread;
  return [left - margin, top - margin, width + 2 * margin, height + 2 * margin];
}

/**
 * Draws a ductus on a canvas in the text colour: as liquid ink where WebGL2 is available,
 * otherwise, and while the context is lost, as a flat fill clipped to the letters. The canvas has
 * `oversample` pixels per device pixel. Returns null if the canvas has no 2D context.
 */
export function createWriting(
  element: HTMLCanvasElement,
  ductus: Ductus,
  all: Stamps,
  look: InkLook,
  oversample = 1,
): Writing | null {
  const context = element.getContext("2d");
  if (!context) return null;
  const [left, top, width] = canvasBox(ductus, look);
  const letters = new Path2D(ductus.ink);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let frame: InkFrame = { left, top, scale: 1 };
  let colour: [number, number, number] = [0, 0, 0];
  let painted = 0;
  let shown = -1;
  const ink = createInk(letters);
  // Ink is used while it is ready; otherwise the nibs are painted flat.
  let flowing = false;

  const reset = () => {
    const ratio = (devicePixelRatio || 1) * oversample;
    element.width = Math.round(element.clientWidth * ratio);
    element.height = Math.round(element.clientHeight * ratio);
    const scale = element.width / width;
    frame = { left, top, scale };
    colour = colourOf(element);
    // Ink frames are copied in at pixel scale; the flat fill is drawn in font units, clipped to
    // the letters.
    if (flowing) {
      ink?.clear();
    } else {
      context.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
      context.clip(letters, "nonzero");
      context.fillStyle = getComputedStyle(element).color;
    }
    painted = 0;
  };

  const show = (time: number) => {
    const end = reached(all, still ? Infinity : time);
    // When going back in time, reset the whole canvas: clearing inside the clip would leave traces
    // along its antialiased edge.
    if (time < shown) reset();
    if (flowing && end !== painted && !ink?.draw(context, frame, all, end, look, colour)) {
      flowing = false;
      reset();
    }
    if (!flowing) paintFlat(context, all, painted, end);
    painted = end;
    shown = time;
  };

  // Redraws from the current moment, as ink or flat.
  const redraw = (asInk: boolean) => {
    flowing = asInk;
    reset();
    show(Math.max(shown, 0));
  };

  const stopWatching = inkPipeline.state.subscribe(({ status }) => redraw(status === "ready"));

  return {
    show,
    resize: () => redraw(flowing),
    release() {
      stopWatching();
      ink?.release();
    },
  };
}
