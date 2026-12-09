// Runs src/main.ts through Vite, so @essayist/core loads as it does in the app, raw text imports
// included.

import { createServer, createServerModuleRunner } from "vite";

const server = await createServer({
  configFile: false,
  root: import.meta.dirname,
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
});
try {
  await createServerModuleRunner(server.environments.ssr, { hmr: false }).import("./src/main.ts");
} finally {
  await server.close();
}
