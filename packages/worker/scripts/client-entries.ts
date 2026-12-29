/**
 * A Vite plugin for the scripts and styles of the pages. Adds them to the client build as inputs,
 * and gives the worker their URLs in `virtual:client-entries`.
 *
 * In dev the URLs are the source paths. In a build they come from the manifest of the client, so
 * the client has to be built before the worker.
 */

import { mapValues } from "@std/collections";
import type { ClientEntry } from "virtual:client-entries";
import type { Manifest, Plugin } from "vite";

const MODULE_ID = "virtual:client-entries";
const RESOLVED_ID = `\0${MODULE_ID}`;

/** Lists the files of the direct and indirect static imports of a chunk. */
function importedFiles(manifest: Manifest, key: string): string[] {
  const reached = new Set<string>();
  const visit = (from: string) => {
    for (const imported of manifest[from]?.imports ?? []) {
      if (reached.has(imported)) continue;
      reached.add(imported);
      visit(imported);
    }
  };
  visit(key);
  reached.delete(key);
  return [...reached].map((imported) => manifest[imported].file);
}

export function builtEntry(manifest: Manifest, source: string, base: string): ClientEntry {
  const chunk = manifest[source];
  if (chunk === undefined) throw new Error(`${source} is not in the manifest of the client`);
  return {
    url: `${base}${chunk.file}`,
    imports: importedFiles(manifest, source).map((file) => `${base}${file}`),
  };
}

const sourceEntry = (source: string, base: string): ClientEntry => ({
  url: `${base}${source}`,
  imports: [],
});

/** `inputs` are source paths from the project root, by name. */
export function clientEntries(inputs: Readonly<Record<string, string>>): Plugin {
  let base = "/";
  let manifest: Manifest | undefined;
  return {
    name: "essayist:client-entries",
    // Shares the manifest between the client and worker builds.
    sharedDuringBuild: true,
    config: () => ({
      environments: { client: { build: { rolldownOptions: { input: { ...inputs } } } } },
    }),
    configResolved(config) {
      base = config.base;
    },
    writeBundle() {
      const { environment } = this;
      if (environment.mode === "build" && environment.name === "client") {
        manifest = environment.manifest;
      }
    },
    resolveId: (source) => (source === MODULE_ID ? RESOLVED_ID : undefined),
    load(id) {
      if (id !== RESOLVED_ID) return;
      if (this.environment.mode === "build" && manifest === undefined) {
        this.error("The client has to be built before the worker");
      }
      const toEntry = (source: string) =>
        manifest === undefined ? sourceEntry(source, base) : builtEntry(manifest, source, base);
      return `export default ${JSON.stringify(mapValues(inputs, toEntry))};`;
    },
  };
}
