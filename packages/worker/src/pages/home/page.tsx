import es from "@essayist/quill/ductus/es";
import essayist from "@essayist/quill/ductus/essayist";
import type { Ductus } from "@essayist/quill/types";
import { type ReadonlySignal, useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";

import { DEFAULT_LOOK, type InkLook } from "#/components/logo/ink/ink.ts";
import Quill from "#/components/logo/Quill.tsx";
import Melt from "#/components/ui/Melt.tsx";

interface LogoLabProps {
  ductus: Ductus;
  /** Classes for the canvases, the first shown alone and the rest in a row below it. */
  sizes: string[];
  /** How much faster than the ductus the writing plays. */
  tempo: ReadonlySignal<number>;
  look: InkLook;
}

/** A ductus written out at a few sizes, with controls to replay, pause and scrub the writing. */
function LogoLab({ ductus, sizes: [first, ...rest], tempo, look }: LogoLabProps) {
  const at = useSignal(0);
  const playing = useSignal(true);

  useEffect(() => {
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      if (playing.value) {
        at.value = Math.min(ductus.duration, at.value + (now - last) * tempo.value);
        if (at.value >= ductus.duration) playing.value = false;
      }
      last = now;
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [ductus]);

  const replay = () => {
    at.value = 0;
    playing.value = true;
  };

  return (
    <section class="flex flex-col items-center gap-8 p-8">
      <Quill ductus={ductus} clock={at} look={look} class={first} />
      <div class="flex items-end gap-8">
        {rest.map((size) => (
          <Quill key={size} ductus={ductus} clock={at} look={look} class={size} />
        ))}
      </div>
      <div class="flex w-full max-w-xl items-center gap-4">
        <Melt class="flex gap-2">
          <button type="button" class="btn btn--solid" onClick={replay}>
            Replay
          </button>
          <button
            type="button"
            class="btn btn--solid"
            onClick={() => (playing.value = !playing.value)}
          >
            {playing.value ? "Pause" : "Play"}
          </button>
        </Melt>
        <input
          type="range"
          class="grow accent-current"
          min={0}
          max={ductus.duration}
          step={1}
          value={at.value}
          aria-label="Moment of the writing"
          onInput={(event) => {
            playing.value = false;
            at.value = Number(event.currentTarget.value);
          }}
        />
        <span class="w-14 text-end tabular-nums">
          {(at.value / 1000 / tempo.value).toFixed(2)}s
        </span>
      </div>
    </section>
  );
}

interface KnobProps {
  label: string;
  value: { value: number };
  min: number;
  max: number;
  step: number;
  unit: string;
}

function Knob({ label, value, min, max, step, unit }: KnobProps) {
  return (
    <label class="flex items-center gap-4">
      <span class="w-20">{label}</span>
      <input
        type="range"
        class="w-64 accent-current"
        min={min}
        max={max}
        step={step}
        value={value.value}
        onInput={(event) => (value.value = Number(event.currentTarget.value))}
      />
      <span class="w-20 tabular-nums">
        {value.value.toFixed(2)}
        {unit}
      </span>
    </label>
  );
}

export default function Page() {
  const tempo = useSignal(1);
  const spread = useSignal(DEFAULT_LOOK.spread);
  const swell = useSignal(DEFAULT_LOOK.swell);
  const wobble = useSignal(DEFAULT_LOOK.wobble);
  const look = { spread: spread.value, swell: swell.value, wobble: wobble.value };
  return (
    <main class="min-h-svh">
      <div class="flex flex-col items-center gap-2 p-8">
        <Knob label="Tempo" value={tempo} min={0.25} max={4} step={0.05} unit="x" />
        <Knob label="Spread" value={spread} min={0} max={20} step={0.5} unit="" />
        <Knob label="Swell" value={swell} min={0} max={3} step={0.05} unit="" />
        <Knob label="Wobble" value={wobble} min={0} max={1} step={0.02} unit="" />
      </div>
      <LogoLab
        ductus={essayist}
        tempo={tempo}
        look={look}
        sizes={["w-full max-w-5xl h-auto", "h-24 w-auto", "h-12 w-auto"]}
      />
      <LogoLab
        ductus={es}
        tempo={tempo}
        look={look}
        sizes={["h-[60svh] w-auto", "h-32 w-auto", "h-16 w-auto", "h-8 w-auto"]}
      />
    </main>
  );
}
