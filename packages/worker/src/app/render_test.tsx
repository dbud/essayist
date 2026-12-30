import { render } from "preact-render-to-string";
import { expect, test, vi } from "vitest";

import { preferencesFromCookie } from "#/models/preferences.ts";

import { Document } from "./render.tsx";

vi.mock("virtual:client-entries", () => ({
  default: {
    editor: { url: "/editor.js", imports: ["/boot.js", "/icons.js"] },
    melt: { url: "/melt.js", imports: ["/gl.js"] },
    styles: { url: "/styles.css", imports: [] },
  },
}));

const url = new URL("http://localhost:5173/");

function renderDocument(values: unknown, scripts?: string[]): string {
  const preferences = preferencesFromCookie(
    `prefs=${encodeURIComponent(JSON.stringify(values))}`,
    url,
  );
  return render(
    <Document
      title="test"
      scripts={scripts}
      data={{ essay: "text" }}
      sentry={{ dsn: "https://dsn.invalid/1" }}
      state={{ timeZone: "UTC" }}
      preferences={preferences}
    >
      <p>content</p>
    </Document>,
  );
}

test("renders the theme and font attributes on the html element", () => {
  const html = renderDocument({
    themeOverride: "dark",
    sansFont: "atkinson",
    serifFont: "vollkorn",
  });
  expect(html).toContain('data-theme="dark"');
  expect(html).toContain('data-sans-font="atkinson"');
  expect(html).toContain('data-serif-font="vollkorn"');
});

test("omits the theme attribute without an override", () => {
  const html = renderDocument({ themeOverride: null });
  expect(html).not.toContain("data-theme");
});

test("lists the scripts of the page in order, before its data", () => {
  const html = renderDocument({}, ["melt", "editor"]);
  const tags = [
    '<link rel="stylesheet" href="/styles.css"/>',
    '<link rel="modulepreload" href="/gl.js"/>',
    '<script type="module" src="/melt.js"></script>',
    '<link rel="modulepreload" href="/boot.js"/>',
    '<link rel="modulepreload" href="/icons.js"/>',
    '<script type="module" src="/editor.js"></script>',
    '<script type="application/json"',
  ];
  const places = tags.map((tag) => html.indexOf(tag));
  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
});

test("fails for a script without a client entry", () => {
  expect(() => renderDocument({}, ["missing"])).toThrow("The client has no entry named missing");
});
