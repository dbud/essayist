import { createServer, createServerModuleRunner } from "vite";

/**
 * Runs the script `entry` of a package. Vite loads it, for the raw text imports of core, and closes
 * once the script has loaded, so the script cannot import modules later.
 */
export async function runScript(root: string, entry: string): Promise<void> {
  const server = await createServer({
    configFile: false,
    root,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, ws: false },
  });
  try {
    await createServerModuleRunner(server.environments.ssr, { hmr: false }).import(entry);
  } finally {
    await server.close();
  }
}
