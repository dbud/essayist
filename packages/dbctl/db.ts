import { fileURLToPath } from "node:url";

import type { D1Database } from "@cloudflare/workers-types";
import { layerCoreD1, layerD1 } from "@essayist/core";
import { Effect, Layer } from "effect";
import { getPlatformProxy } from "wrangler";

/** The D1 binding from wrangler, closed when the layer is released. */
const layerDatabase = (remote: boolean) =>
  Effect.acquireRelease(
    // without --remote, the database is in the dev state of the worker and nothing goes over the
    // network; by default, wrangler looks for the state in the working directory
    Effect.promise(() =>
      getPlatformProxy<{ DB: D1Database }>({
        configPath: path("./wrangler.jsonc"),
        ...(remote
          ? { persist: false }
          : { remoteBindings: false, persist: { path: `${workerDir}/.wrangler/state/v3` } }),
      }),
    ),
    (proxy) => Effect.promise(() => proxy.dispose()),
  ).pipe(
    Effect.map(({ env }) => layerD1(env.DB)),
    Layer.unwrap,
  );

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/** The worker package: its dev state holds the local database, and its wrangler config the
/** migrations. */
export const workerDir = path("../worker");

/** The core services and `SqlClient`, over the local or the deployed database. */
export const layerStore = (remote: boolean) =>
  Layer.provideMerge(layerCoreD1, layerDatabase(remote));
