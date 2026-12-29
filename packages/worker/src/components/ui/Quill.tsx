import type { Ductus } from "@essayist/quill/types";
import type { ReadonlySignal } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";

import { DEFAULT_LOOK, type InkLook } from "#/quill/ink/ink.ts";
import { inkPipeline } from "#/quill/ink/pipeline.ts";
import { stamps } from "#/quill/stamps.ts";
import { canvasBox, createWriting } from "#/quill/writing.ts";

interface QuillProps {
  ductus: Ductus;
  /** The moment of the writing to show, in milliseconds. Without it, the writing plays once. */
  clock?: ReadonlySignal<number>;
  /** Playback speed relative to the ductus, when the writing plays by itself. */
  tempo?: number;
  /** Ink settings, used where WebGL2 is available. */
  look?: InkLook;
  /**
   * Scales the canvas to the largest size that fits its nearest size container (an ancestor with
   * `container-type: size`), keeping its aspect ratio.
   */
  fit?: boolean;
  oversample?: number;
  class?: string;
}

/**
 * Writes out the letters of a ductus on a canvas the way a pen would, in the text colour: as liquid
 * ink where WebGL2 is available, otherwise as a flat fill.
 */
export default function Quill({
  ductus,
  clock,
  tempo = 1,
  look = DEFAULT_LOOK,
  fit = false,
  oversample = 1,
  class: className = "",
}: QuillProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const all = useMemo(() => stamps(ductus), [ductus]);
  const [, , width, height] = canvasBox(ductus, look);

  // The writing is created after the ink is loaded, so its first stroke is in ink.
  const inkLoading = inkPipeline.state.value.status === "loading";
  useEffect(() => {
    const ink = inkPipeline.acquire();
    return () => ink?.release();
  }, []);

  useEffect(() => {
    if (inkLoading) return;
    const element = canvas.current;
    const writing = element && createWriting(element, ductus, all, look, oversample);
    if (!element || !writing) return;
    const resized = new ResizeObserver(() => writing.resize());
    resized.observe(element);
    // Browser zoom changes the pixel ratio without resizing the element.
    let ratio = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    const rezoomed = () => {
      writing.resize();
      ratio = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      ratio.addEventListener("change", rezoomed, { once: true });
    };
    ratio.addEventListener("change", rezoomed, { once: true });

    const stopClock = clock?.subscribe((time) => writing.show(time));
    let frame = 0;
    if (!clock) {
      const begun = performance.now();
      frame = requestAnimationFrame(function tick(now) {
        const time = (now - begun) * tempo;
        writing.show(time);
        if (time < ductus.duration) frame = requestAnimationFrame(tick);
      });
    }
    return () => {
      stopClock?.();
      cancelAnimationFrame(frame);
      resized.disconnect();
      ratio.removeEventListener("change", rezoomed);
      writing.release();
    };
  }, [inkLoading, all, clock, tempo, oversample, look.spread, look.swell, look.wobble]);

  return (
    <canvas
      ref={canvas}
      class={`quill ${className}`}
      style={{
        aspectRatio: `${width} / ${height}`,
        width: fit ? `min(100cqw, ${(100 * width) / height}cqh)` : undefined,
      }}
      aria-hidden="true"
    />
  );
}
