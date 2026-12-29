import { assert } from "@std/assert";
import { type ComponentChild, hydrate } from "preact";

import { AppProviders } from "#/app/providers.tsx";
import { APP_STATE_SCRIPT_ID, PAGE_DATA_SCRIPT_ID } from "#/app/seeds.tsx";
import { type AppState } from "#/app/state.ts";
import { type Preferences, preferencesFromCookie } from "#/models/preferences.ts";
import { parseTimeZone } from "#/utils/timeZone.ts";

import { setupSentry } from "./sentry.ts";

function parseSeed<T>(id: string, fallback?: T): T {
  const text = document.getElementById(id)?.textContent;
  if (text === undefined) {
    assert(fallback !== undefined, `boot: #${id} missing from the document`);
    return fallback;
  }
  return JSON.parse(text) as T;
}

/** Sets the time zone to that of the browser, if known. */
function withBrowserTimeZone(state: AppState): AppState {
  const timeZone = parseTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  return timeZone === undefined ? state : { ...state, timeZone };
}

/** Inputs for a page to set up its app before hydration, when no context is available yet. */
export interface BootInput<Data> {
  readonly data: Data;
  readonly preferences: Preferences;
  readonly state: AppState;
}

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the generic types the seed parse with the page's declared data type
export async function boot<Data>(page: (input: BootInput<Data>) => ComponentChild): Promise<void> {
  setupSentry();

  if (import.meta.env.DEV) {
    await import("preact/debug");
    const ms = Number(new URLSearchParams(location.search).get("hydrationDelay"));
    if (ms > 0) {
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
  }

  const data = parseSeed<Data>(PAGE_DATA_SCRIPT_ID);
  const state = withBrowserTimeZone(parseSeed<AppState>(APP_STATE_SCRIPT_ID));
  const preferences = preferencesFromCookie(document.cookie, new URL(location.href));

  hydrate(
    <AppProviders state={state} preferences={preferences}>
      {page({ data, preferences, state })}
    </AppProviders>,
    document.body,
  );
}
