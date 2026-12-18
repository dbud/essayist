import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { loadModule } from "@essayist/cli/run";
import type { ClaudeServer } from "@essayist/harness/serve";
import type { Plugin } from "vite";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * Serves the model calls of the worker with `claude -p` at `path`, in `vite dev` only. The worker
 * reaches it through `DEV_MODEL_URL`. The server starts with the first request; requests from other
 * machines get a 403.
 */
export function devModel(path: string): Plugin {
  return {
    name: "essayist:dev-model",
    apply: "serve",
    configureServer(server) {
      let started: Promise<{ claude: ClaudeServer; unload: () => Promise<void> }> | undefined;

      // Loaded through Vite, for the raw text imports of core.
      const start = async () => {
        const entry = fileURLToPath(import.meta.resolve("@essayist/harness/serve"));
        const { exports, close } = await loadModule<typeof import("@essayist/harness/serve")>(
          dirname(entry),
          entry,
        );
        return { claude: await exports.startClaudeServer(), unload: close };
      };

      server.middlewares.use(path, (req, res, next) => {
        if (!LOOPBACK.has(req.socket.remoteAddress ?? "")) {
          res.statusCode = 403;
          res.end();
          return;
        }
        started ??= start();
        started.then(({ claude }) => claude.handle(req, res), next);
      });
      server.httpServer?.once("close", () => {
        // a server that failed to start has nothing to close
        void started?.then(
          async ({ claude, unload }) => {
            await claude.close();
            await unload();
          },
          () => undefined,
        );
      });
    },
  };
}
