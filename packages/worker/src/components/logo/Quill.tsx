import type { Ductus } from "@essayist/quill/types";
import type { ReadonlySignal } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";

import { paint, reached, stamps } from "./quill-pen.ts";

interface QuillProps {
  ductus: Ductus;
  /** The moment of the writing to show, in milliseconds; without it the writing plays once. */
  clock?: ReadonlySignal<number>;
  /** How much faster than the ductus the writing plays, when it plays by itself. */
  tempo?: number;
  class?: string;
}

/**
 * Writes out the letters of a ductus on a canvas, as a pen would: its nib stamped along each stroke
 * as far as the pen has got, clipped to the letters, in the colour of the text.
 */
export default function Quill({ ductus, clock, tempo = 1, class: className = "" }: QuillProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const all = useMemo(() => stamps(ductus), [ductus]);
  const [left, top, width, height] = ductus.viewBox.split(" ").map(Number);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const ink = new Path2D(ductus.ink);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let painted = 0;
    let shown = -1;

    const reset = () => {
      const ratio = devicePixelRatio || 1;
      element.width = Math.round(element.clientWidth * ratio);
      element.height = Math.round(element.clientHeight * ratio);
      const scale = element.width / width;
      context.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
      context.clip(ink, "nonzero");
      context.fillStyle = getComputedStyle(element).color;
      painted = 0;
    };

    const show = (time: number) => {
      const end = reached(all, still ? Infinity : time);
      // going back, the canvas is reset whole: clearing inside the clip would leave traces at its
      // smoothed edge
      if (time < shown) reset();
      paint(context, all, painted, end);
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
  }, [all, clock, tempo]);

  return (
    <canvas
      ref={canvas}
      class={`quill ${className}`}
      style={{ aspectRatio: `${width} / ${height}` }}
      aria-hidden="true"
    />
  );
}
