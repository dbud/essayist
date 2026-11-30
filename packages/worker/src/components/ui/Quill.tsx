import type { Ductus } from "@essayist/quill/types";
import type { ReadonlySignal } from "@preact/signals";
import { useEffect, useMemo, useRef } from "preact/hooks";

import { DEFAULT_LOOK, type InkLook } from "#/quill/ink/ink.ts";
import { stamps } from "#/quill/stamps.ts";
import { createWriting } from "#/quill/writing.ts";

interface QuillProps {
  ductus: Ductus;
  /** The moment of the writing to show, in milliseconds. Without it, the writing plays once. */
  clock?: ReadonlySignal<number>;
  /** Playback speed relative to the ductus, when the writing plays by itself. */
  tempo?: number;
  /** Ink settings, used where WebGL2 is available. */
  look?: InkLook;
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
  class: className = "",
}: QuillProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const all = useMemo(() => stamps(ductus), [ductus]);
  const [, , width, height] = ductus.viewBox.split(" ").map(Number);

  useEffect(() => {
    const element = canvas.current;
    const writing = element && createWriting(element, ductus, all, look);
    if (!element || !writing) return;
    const resized = new ResizeObserver(() => writing.resize());
    resized.observe(element);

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
      writing.release();
    };
  }, [all, clock, tempo, look.spread, look.swell, look.wobble]);

  return (
    <canvas
      ref={canvas}
      class={`quill ${className}`}
      style={{ aspectRatio: `${width} / ${height}` }}
      aria-hidden="true"
    />
  );
}
