import type { Ductus } from "@essayist/quill/types";
import type { ReadonlySignal } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";

import { createInkPass, type InkLook, type InkPass } from "./ink-gl.ts";
import { layInk, paintFlat, reached, stamps } from "./quill-pen.ts";

interface QuillProps {
  ductus: Ductus;
  /** The moment of the writing to show, in milliseconds; without it the writing plays once. */
  clock?: ReadonlySignal<number>;
  /** How much faster than the ductus the writing plays, when it plays by itself. */
  tempo?: number;
  /** How the ink sits on the paper, where WebGL2 can draw it. */
  look?: Partial<Omit<InkLook, "colour">>;
  class?: string;
}

/** The colour of an element as red, green and blue from 0 to 1, whatever form CSS gives it in. */
function colourOf(element: HTMLElement): [number, number, number] {
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return [0, 0, 0];
  probe.fillStyle = getComputedStyle(element).color;
  probe.fillRect(0, 0, 1, 1);
  const [red, green, blue] = probe.getImageData(0, 0, 1, 1).data;
  return [red / 255, green / 255, blue / 255];
}

/**
 * Writes out the letters of a ductus on a canvas, as a pen would: its nib stamped along each stroke
 * as far as the pen has got, clipped to the letters, in the colour of the text. Where WebGL2 runs,
 * the ink pass turns the stamps into liquid ink; elsewhere they are painted flat.
 */
export default function Quill({
  ductus,
  clock,
  tempo = 1,
  look: { spread = 10, swell = 1.35, wobble = 0.72 } = {},
  class: className = "",
}: QuillProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // a canvas keeps the first kind of context it gets, so the pass is made once
  const pass = useRef<InkPass | null | undefined>(undefined);
  const all = useMemo(() => stamps(ductus), [ductus]);
  const [left, top, width, height] = ductus.viewBox.split(" ").map(Number);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    if (pass.current === undefined) pass.current = createInkPass(element);
    const gpu = pass.current;
    // with the ink pass, the nibs are laid on a canvas of their own that the pass reads
    const laid = gpu ? document.createElement("canvas") : element;
    const context = laid.getContext("2d");
    if (!context) return;
    const letters = new Path2D(ductus.ink);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ink = { spread, swell, wobble, colour: colourOf(element) };
    let sheet = { left, top, scale: 1 };
    let painted = 0;
    let shown = -1;
    let changed = true;

    const reset = () => {
      const ratio = devicePixelRatio || 1;
      element.width = Math.round(element.clientWidth * ratio);
      element.height = Math.round(element.clientHeight * ratio);
      laid.width = element.width;
      laid.height = element.height;
      const scale = element.width / width;
      sheet = { left, top, scale };
      context.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
      context.clip(letters, "nonzero");
      context.fillStyle = getComputedStyle(element).color;
      painted = 0;
      changed = true;
    };

    const show = (time: number) => {
      const end = reached(all, still ? Infinity : time);
      // going back, the canvas is reset whole: clearing inside the clip would leave traces at its
      // smoothed edge
      if (time < shown) reset();
      if (end > painted) {
        if (gpu) layInk(context, all, painted, end);
        else paintFlat(context, all, painted, end);
        changed = true;
      }
      if (gpu && changed) gpu.draw(laid, sheet, ink);
      changed = false;
      painted = end;
      shown = time;
    };

    reset();
    const resized = new ResizeObserver(() => {
      reset();
      show(shown < 0 ? 0 : shown);
    });
    resized.observe(element);

    if (clock) {
      const stop = clock.subscribe(show);
      return () => {
        stop();
        resized.disconnect();
      };
    }
    const begun = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const time = (now - begun) * tempo;
      show(time);
      if (time < ductus.duration) frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
    };
  }, [all, clock, tempo, spread, swell, wobble]);

  return (
    <canvas
      ref={canvas}
      class={`quill ${className}`}
      style={{ aspectRatio: `${width} / ${height}` }}
      aria-hidden="true"
    />
  );
}
