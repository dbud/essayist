import es from "@essayist/quill/ductus/es";
import { useSignal } from "@preact/signals";
import { useEffect } from "preact/hooks";

import Quill from "#/components/logo/Quill.tsx";
import { Toaster } from "#/components/Toaster.tsx";
import Melt from "#/components/ui/Melt.tsx";
import { showTaskToast, showToast } from "#/models/utils/toast.ts";

import MeltDemo from "./MeltDemo.tsx";

function runTask() {
  const task = showTaskToast("Reviewing essay");
  const total = 8;
  let done = 0;
  const timer = setInterval(() => {
    done++;
    if (done < total) {
      task.step(`Reviewing paragraph ${done + 1} of ${total}`, { done, total });
    } else {
      clearInterval(timer);
      task.settle(`Reviewed ${total} paragraphs`, true);
    }
  }, 600);
}

function seedToasts() {
  showToast("Saved");
  showToast("Imported 3 files from Google Docs", "success");
  showToast("Could not reach the server. Your changes are kept locally.", "error");
  showToast("Uploading images", "info", { done: 2, total: 5 });
}

/** The logo written out at a few sizes, with controls to replay, pause and scrub the writing. */
function LogoLab() {
  const at = useSignal(0);
  const playing = useSignal(true);

  useEffect(() => {
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      if (playing.value) {
        at.value = Math.min(es.duration, at.value + now - last);
        if (at.value >= es.duration) playing.value = false;
      }
      last = now;
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const replay = () => {
    at.value = 0;
    playing.value = true;
  };

  return (
    <section class="flex flex-col items-center gap-8 p-8">
      <Quill ductus={es} clock={at} class="h-[60svh] w-auto" />
      <div class="flex items-end gap-8">
        <Quill ductus={es} clock={at} class="h-32 w-auto" />
        <Quill ductus={es} clock={at} class="h-16 w-auto" />
        <Quill ductus={es} clock={at} class="h-8 w-auto" />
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
          max={es.duration}
          step={1}
          value={at.value}
          aria-label="Moment of the writing"
          onInput={(event) => {
            playing.value = false;
            at.value = Number(event.currentTarget.value);
          }}
        />
        <span class="w-14 text-end tabular-nums">{(at.value / 1000).toFixed(2)}s</span>
      </div>
    </section>
  );
}

function HomePage() {
  // useEffect(seedToasts, []);

  return (
    <main class="min-h-svh">
      <LogoLab />
      <MeltDemo />
      <Melt class="flex flex-wrap items-start gap-4 p-8">
        <button type="button" class="btn btn--solid" onClick={() => showToast("Saved")}>
          Info
        </button>
        <button
          type="button"
          class="btn btn--solid"
          onClick={() => showToast("Imported 3 files from Google Docs", "success")}
        >
          Success
        </button>
        <button
          type="button"
          class="btn btn--solid"
          onClick={() => showToast("Could not reach the server", "error")}
        >
          Error
        </button>
        <button type="button" class="btn btn--solid" onClick={runTask}>
          Task
        </button>
        <button type="button" class="btn btn--solid" onClick={seedToasts}>
          All
        </button>
      </Melt>

      <Toaster />
    </main>
  );
}

export default function Page() {
  return <HomePage />;
}
