import { defineConfig } from "vitest/config";

import { clientEntries } from "./scripts/client-entries.ts";

export default defineConfig({
  plugins: [clientEntries({})],
  test: {
    include: [
      "scripts/**/*_test.ts",
      "scripts/**/*_test.tsx",
      "src/**/*_test.ts",
      "src/**/*_test.tsx",
    ],
  },
});
