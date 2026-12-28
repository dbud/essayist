import { Moon, Sun } from "lucide-preact";

import { useBooting } from "#/hooks/useBooting.ts";
import { usePreferences } from "#/models/preferences.ts";

import Melt from "./ui/Melt.tsx";
import Swap from "./ui/Swap.tsx";
import Tip from "./ui/Tip.tsx";

export function useDarkTheme(): boolean {
  const { theme, themeOverride } = usePreferences();
  const booting = useBooting();
  // The server cannot know the system scheme: it renders the pinned theme, or light when there is
  // none. The first client render has to match it.
  return booting.value ? themeOverride.value === "dark" : theme.value === "dark";
}

/** Two-state theme toggle: three states in the model, two in the UI.
    Shows the resolved scheme; the next press either pins the opposite
    value or reverts to the system default (dropping the override). */
export default function ThemeToggle() {
  const { toggleTheme } = usePreferences();
  const dark = useDarkTheme();
  return (
    <Melt class="tight:hidden">
      <Swap on={String(dark)}>
        <button
          type="button"
          class="btn"
          aria-label={`Switch to ${dark ? "light" : "dark"} theme`}
          onClick={toggleTheme}
        >
          {dark ? <Moon class="swap--rotate" /> : <Sun class="swap--rotate" />}
          <Tip end>Read and write on a {dark ? "light" : "dark"} page.</Tip>
        </button>
      </Swap>
    </Melt>
  );
}
