import { expect, test } from "vitest";

import { safeNext } from "./nextUrl.ts";

test("a path on the site is kept", () => {
  expect(safeNext("/editor/a.md?x=1#y")).toBe("/editor/a.md?x=1#y");
});

test.each([null, "", "editor", "https://evil.example", "//evil.example"])(
  "%j leads home",
  (next) => {
    expect(safeNext(next)).toBe("/");
  },
);

test.each(["/\\evil.example", "/\t/evil.example", "//"])(
  "%j leads home, as a browser would leave the site",
  (next) => {
    expect(safeNext(next)).toBe("/");
  },
);

test.each(["/login", "/oauth/signout"])("%j leads home, so sign-in doesn't loop", (next) => {
  expect(safeNext(next)).toBe("/");
});
