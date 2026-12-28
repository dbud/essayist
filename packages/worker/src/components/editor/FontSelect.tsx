import { useSignal } from "@preact/signals";
import { ChevronDown } from "lucide-preact";

import Melt from "#/components/ui/Melt.tsx";
import Swap from "#/components/ui/Swap.tsx";
import Tip from "#/components/ui/Tip.tsx";
import { useClickOutside } from "#/hooks/useClickOutside.ts";
import { usePreferences } from "#/models/preferences.ts";

export const READING_FONT_OPTIONS: { value: string; label: string }[] = [
  { value: "font-serif", label: "Serif" },
  { value: "font-sans", label: "Sans" },
  { value: "font-mono", label: "Mono" },
];

export default function FontSelect() {
  const { viewerFont } = usePreferences();
  const open = useSignal(false);
  const close = () => (open.value = false);
  const ref = useClickOutside(open.value ? close : undefined);
  const current =
    READING_FONT_OPTIONS.find((o) => o.value === viewerFont.value) ?? READING_FONT_OPTIONS[0];

  return (
    <Melt class="inline-flex tight:hidden" ref={ref}>
      <Swap on={current.value}>
        <button
          type="button"
          class="btn"
          aria-expanded={open.value}
          aria-label={`Reading font: ${current.label}`}
          onClick={() => (open.value = !open.value)}
        >
          <span class="inline-flex gap-1">
            <span class={current.value}>Aa</span>
          </span>
          <ChevronDown class="chevron" data-static />
          <Tip end>Read and write in a different typeface.</Tip>
        </button>
      </Swap>
      <div class={`dropdown dropdown--origin-start ${open.value ? "is-open" : ""}`}>
        <div class="menu">
          <ul class="menu-rows" data-stagger>
            {READING_FONT_OPTIONS.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  class={`menu-btn ${o.value === viewerFont.value ? "is-selected" : ""}`}
                  onClick={() => {
                    viewerFont.value = o.value;
                    close();
                  }}
                >
                  <span class={o.value}>Aa</span>
                  <span class={o.value}>{o.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Melt>
  );
}
