import type { Manifest } from "vite";
import { expect, test } from "vitest";

import { builtEntry } from "./client-entries.ts";

const MANIFEST: Manifest = {
  "pages/editor.tsx": {
    file: "assets/editor-1.js",
    imports: ["_boot.js", "_icons.js"],
    dynamicImports: ["dialog.tsx"],
  },
  "_boot.js": { file: "assets/boot-2.js", imports: ["_shared.js"] },
  "_icons.js": { file: "assets/icons-3.js", imports: ["_shared.js"] },
  "_shared.js": { file: "assets/shared-4.js", imports: ["_boot.js"] },
  "dialog.tsx": { file: "assets/dialog-5.js" },
  "styles.css": { file: "assets/styles-6.css" },
};

test("a script entry lists each static import once, without the dynamic ones", () => {
  expect(builtEntry(MANIFEST, "pages/editor.tsx", "/")).toEqual({
    url: "/assets/editor-1.js",
    imports: ["/assets/boot-2.js", "/assets/shared-4.js", "/assets/icons-3.js"],
  });
});

test("a style sheet has no imports", () => {
  expect(builtEntry(MANIFEST, "styles.css", "/")).toEqual({
    url: "/assets/styles-6.css",
    imports: [],
  });
});

test("an entry missing from the manifest fails the build", () => {
  expect(() => builtEntry(MANIFEST, "pages/missing.tsx", "/")).toThrow("pages/missing.tsx");
});
