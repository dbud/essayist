import { createServer, createServerModuleRunner } from "vite";

export interface LoadedModule<T> {
  readonly exports: T;
  /** Closes the Vite server. Afterwards the module cannot import modules. */
  readonly close: () => Promise<void>;
}

/** Loads the module `entry` of a package through Vite, for the raw text imports of core. */
export async function loadModule<T>(root: string, entry: string): Promise<LoadedModule<T>> {
  const server = await createServer({
    configFile: false,
    root,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, ws: false },
  });
  try {
    const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
    const exports = await runner.import<T>(entry);
    return { exports, close: () => server.close() };
  } catch (error) {
    await server.close();
    throw error;
  }
}

/**
 * Runs the script `entry` of a package. Vite closes once the script has loaded, so the script
 * cannot import modules later.
 */
export async function runScript(root: string, entry: string): Promise<void> {
  const { close } = await loadModule(root, entry);
  await close();
}
