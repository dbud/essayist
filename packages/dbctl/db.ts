// The database the dbctl commands work on, through the D1 binding wrangler gives a node script: the
// database of the vite dev server by default, or with --remote the deployed database.

import { fileURLToPath } from "node:url";

import type { D1Database } from "@cloudflare/workers-types";
import { runCommand } from "@essayist/cli";
import { type CoreServices, layerCoreD1, layerD1 } from "@essayist/core";
import { Effect, type FileSystem, Layer } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";
import { getPlatformProxy } from "wrangler";

/** Options shared by all dbctl commands, declared on the root command. */
export type DbctlGlobals = {
  /** Only ever true or absent: --remote works on the deployed database. */
  remote?: true;
};

/** Runs a command over the core services and their database. */
export const runStore = <E extends { readonly message: string }>(
  globals: DbctlGlobals,
  command: Effect.Effect<void, E, CoreServices | SqlClient | FileSystem.FileSystem>,
) =>
  command.pipe(Effect.provide(Layer.provideMerge(layerCoreD1, layerDatabase(globals))), runCommand);

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/** The D1 binding, closed with the layer. */
const layerDatabase = ({ remote }: DbctlGlobals) =>
  Effect.acquireRelease(
    // locally the same binding is kept off the network, and its file is found by the database id in
    // the dev state of the worker; the default state path is relative to the working directory
    Effect.promise(() =>
      getPlatformProxy<{ DB: D1Database }>({
        configPath: path("./wrangler.jsonc"),
        ...(remote === true
          ? { persist: false }
          : { remoteBindings: false, persist: { path: path("../worker/.wrangler/state/v3") } }),
      }),
    ),
    (proxy) => Effect.promise(() => proxy.dispose()),
  ).pipe(
    Effect.map(({ env }) => layerD1(env.DB)),
    Layer.unwrap,
  );
