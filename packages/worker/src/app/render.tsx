import type { MiddlewareHandler } from "hono";
import type { ComponentChildren } from "preact";
import { render } from "preact-render-to-string";
import clientEntries, { type ClientEntry } from "virtual:client-entries";

import { encodeUser } from "#/auth/user.ts";
import { env } from "#/env.ts";
import { type Preferences, preferencesFromCookie } from "#/models/preferences.ts";
import { parseTimeZone } from "#/utils/timeZone.ts";

import { AppProviders } from "./providers.tsx";
import { AppStateScript, PageDataScript } from "./seeds.tsx";
import { type AppState } from "./state.ts";

export interface PageProps {
  readonly title: string;
  /** Names of client entries, in execution order. */
  readonly scripts?: readonly string[];
  readonly data?: unknown;
}

export interface DocumentProps extends PageProps {
  readonly sentry: {
    readonly dsn: string;
    readonly environment?: string;
    readonly release?: string;
  };
  readonly state: AppState;
  readonly preferences: Preferences;
  readonly children?: ComponentChildren;
}

function clientEntry(name: string): ClientEntry {
  const entry = clientEntries[name];
  if (entry === undefined) throw new Error(`The client has no entry named ${name}`);
  return entry;
}

function EntryScript({ name }: { readonly name: string }) {
  const { url, imports } = clientEntry(name);
  return (
    <>
      {imports.map((imported) => (
        <link key={imported} rel="modulepreload" href={imported} />
      ))}
      <script type="module" src={url} />
    </>
  );
}

export function Document({
  title,
  scripts = [],
  data,
  sentry,
  state,
  preferences,
  children,
}: DocumentProps) {
  const { themeOverride, sansFont, serifFont } = preferences;
  return (
    <html
      lang="en"
      data-theme={themeOverride.value}
      data-sans-font={sansFont.value}
      data-serif-font={serifFont.value}
    >
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta
          name="sentry-dsn"
          content={sentry.dsn}
          data-environment={sentry.environment}
          data-release={sentry.release}
        />
        <link rel="stylesheet" href={clientEntry("styles").url} />
        {import.meta.env.DEV && <script type="module" src="/@vite/client" />}
        {scripts.map((name) => (
          <EntryScript key={name} name={name} />
        ))}
        {data !== undefined && <PageDataScript data={data} />}
        <AppStateScript state={state} />
      </head>
      <body class="h-dvh flex flex-col">
        <AppProviders state={state} preferences={preferences}>
          {children}
        </AppProviders>
      </body>
    </html>
  );
}

export const pageRenderer: MiddlewareHandler = async (c, next) => {
  const e = env(c.env);
  c.setRenderer((content, props) => {
    const user = c.get("auth-user");
    const state = {
      user: user === undefined ? undefined : encodeUser(user),
      sessionId: c.get("auth-session-id"),
      timeZone: parseTimeZone(c.req.raw.cf?.timezone) ?? "UTC",
    };
    const preferences = preferencesFromCookie(c.req.header("cookie"), new URL(c.req.url));
    const sentry = {
      dsn: e.sentryDsn,
      environment: e.sentryEnvironment,
      release: e.sentryRelease,
    };
    const node = (
      <Document {...props} sentry={sentry} state={state} preferences={preferences}>
        {content}
      </Document>
    );
    return c.html(`<!doctype html>${render(node)}`);
  });
  await next();
};
