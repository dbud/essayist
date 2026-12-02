import { useSignal } from "@preact/signals";
import {
  ChevronDown,
  LogOut,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Settings2,
  SlidersVertical,
  Sun,
} from "lucide-preact";

import type { UserData } from "#/app/state.ts";
import Avatar from "#/components/Avatar.tsx";
import { READING_FONT_OPTIONS } from "#/components/editor/FontSelect.tsx";
import { useDarkTheme } from "#/components/ThemeToggle.tsx";
import Collapsible from "#/components/ui/Collapsible.tsx";
import Melt, { meltDebug, meltEnabled } from "#/components/ui/Melt.tsx";
import Segmented from "#/components/ui/Segmented.tsx";
import Toggle from "#/components/ui/Toggle.tsx";
import { useClickOutside } from "#/hooks/useClickOutside.ts";
import { AUTO_SAVE_INTERVAL_VALUES } from "#/models/preferences.ts";
import { usePreferences } from "#/models/preferences.ts";
import { clearPreferencesCookie } from "#/utils/preferencesCookie.ts";

import FontAxisSelect, { SANS_FONT_OPTIONS, SERIF_FONT_OPTIONS } from "./FontAxisSelect.tsx";
import MarkStyleSelect from "./MarkStyleSelect.tsx";

interface SettingsMenuProps {
  user: UserData;
}

const INTERVAL_OPTIONS = AUTO_SAVE_INTERVAL_VALUES.map((seconds) => ({
  value: seconds,
  label: seconds >= 60 ? `${seconds / 60} min` : `${seconds}s`,
}));

export default function SettingsMenu({ user }: SettingsMenuProps) {
  const {
    debugSidebarOpened,
    sansFont,
    serifFont,
    viewerFont,
    autoSave,
    autoSaveInterval,
    toggleTheme,
  } = usePreferences();
  const dark = useDarkTheme();
  const open = useSignal(false);
  const close = () => (open.value = false);
  const ref = useClickOutside(open.value ? close : undefined);
  const readingAxis = { signal: viewerFont, options: READING_FONT_OPTIONS };
  const sansAxis = { signal: sansFont, options: SANS_FONT_OPTIONS };
  const serifAxis = {
    signal: serifFont,
    options: SERIF_FONT_OPTIONS,
  };
  return (
    <Melt class="inline-flex" ref={ref}>
      <button
        type="button"
        class="btn"
        aria-label="Settings"
        aria-expanded={open.value}
        onClick={() => (open.value = !open.value)}
      >
        <Settings2 />
        <span class="compact:hidden">Settings</span>
        <ChevronDown class="chevron tight:hidden" />
      </button>
      <div class={`dropdown dropdown--origin-end ${open.value ? "is-open" : ""}`}>
        <div class="menu">
          <ul class="menu-rows" data-stagger>
            <li class="pointer-events-none flex gap-2">
              <span class="grid h-10 w-10">
                <Avatar user={user} />
              </span>
              <div class="flex flex-col min-w-0 pt-1 pr-12">
                <div class="truncate">{user.name ?? user.email}</div>
              </div>
            </li>
            <li class="hidden tight:block">
              <button type="button" class="menu-btn" onClick={toggleTheme}>
                {dark ? <Sun /> : <Moon />}
                {dark ? "Switch to light theme" : "Switch to dark theme"}
              </button>
            </li>
            <li class="flex flex-col min-w-52">
              <button
                type="button"
                role="switch"
                aria-checked={autoSave.value}
                class={`menu-btn toggle-row ${autoSave.value ? "is-on" : ""}`}
                onClick={() => (autoSave.value = !autoSave.value)}
              >
                <span>Autosave</span>
                <Toggle />
              </button>
              <Collapsible open={autoSave.value} fade>
                <Segmented
                  value={autoSaveInterval}
                  options={INTERVAL_OPTIONS}
                  label="Autosave interval"
                  class="mt-2"
                />
              </Collapsible>
            </li>
            <li>
              <button
                type="button"
                class="menu-btn"
                onClick={() => {
                  debugSidebarOpened.value = !debugSidebarOpened.value;
                  close();
                }}
              >
                {debugSidebarOpened.value ? <PanelRightClose /> : <PanelRightOpen />}
                {debugSidebarOpened.value ? "Hide debug sidebar" : "Show debug sidebar"}
              </button>
            </li>
            {user.role === "admin" && (
              <>
                <li>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={meltEnabled.value}
                    class={`menu-btn toggle-row ${meltEnabled.value ? "is-on" : ""}`}
                    onClick={() => (meltEnabled.value = !meltEnabled.value)}
                  >
                    <span>Melt shader</span>
                    <Toggle />
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={meltDebug.value}
                    class={`menu-btn toggle-row ${meltDebug.value ? "is-on" : ""}`}
                    onClick={() => (meltDebug.value = !meltDebug.value)}
                  >
                    <span>Melt outlines</span>
                    <Toggle />
                  </button>
                </li>
                <li>
                  <a href="/admin" class="menu-btn" onClick={close}>
                    <SlidersVertical />
                    Control panel
                  </a>
                </li>
              </>
            )}
            <li>
              <button
                type="button"
                class="menu-btn"
                onClick={() => {
                  localStorage.clear();
                  clearPreferencesCookie(new URL(location.href));
                  location.reload();
                  close();
                }}
              >
                <RotateCcw />
                Clear cache
              </button>
            </li>
            <li>
              <a href="/oauth/signout" class="menu-btn" onClick={close}>
                <LogOut />
                Sign out
              </a>
            </li>
          </ul>
        </div>
        <FontAxisSelect axis={readingAxis} label="Reading font" class="hidden tight:block" />
        <FontAxisSelect axis={sansAxis} label="Interface font" />
        <FontAxisSelect axis={serifAxis} label="Serif font" />
        <MarkStyleSelect />
      </div>
    </Melt>
  );
}
