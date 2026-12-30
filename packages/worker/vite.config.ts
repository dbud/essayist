import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { cloudflare } from "@cloudflare/vite-plugin";
import { sentryCloudflareVitePlugin } from "@sentry/cloudflare/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

import pkg from "./package.json" with { type: "json" };
import { clientAllowlist } from "./scripts/client-allowlist.ts";
import { clientEntries } from "./scripts/client-entries.ts";
import { devModel } from "./scripts/dev-model.ts";

// Requires vite's own rolldown, so the analyzer version matches the builder.
const requireFromVite = createRequire(import.meta.resolve("vite"));
const { bundleAnalyzerPlugin } = requireFromVite("rolldown/experimental");

// The client script of each page, by file name.
const pageScripts = Object.fromEntries(
  readdirSync("src/client/pages")
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => [file.replace(/\.tsx$/, ""), `src/client/pages/${file}`]),
);

function moduleBindings(environment: string, bindings: Record<string, string>): Plugin {
  return {
    name: "essayist:module-bindings",
    enforce: "pre",
    resolveId(source) {
      if (this.environment?.name !== environment) return;
      const binding = bindings[source];
      if (binding === undefined) return;
      return fileURLToPath(new URL(binding, import.meta.url));
    },
  };
}

const output = ".cloudflare/output/v1/workers/default";

// Uploads the source maps of the client and the worker to Sentry. Needs SENTRY_AUTH_TOKEN,
// SENTRY_RELEASE, SENTRY_ORG and SENTRY_PROJECT; logs a warning and skips the upload without them.
// The client sets no source maps of its own: the plugin turns hidden ones on for the upload and
// keeps them out of the build output. The maps of the worker stay.
const sentryMaps = sentryVitePlugin({
  telemetry: false,
  // Leaves the release out of the scripts, so unchanged files keep their names between releases.
  release: { inject: false },
  errorHandler: (error) => console.warn(error),
  sourcemaps: {
    assets: [
      `${output}/bundle/**/*.js`,
      `${output}/bundle/**/*.js.map`,
      `${output}/assets/assets/*.js`,
      `${output}/assets/assets/*.js.map`,
    ],
  },
});

export default defineConfig({
  plugins: [
    // Specifiers the client environment re-binds to dependency-free modules, keeping server-only
    // modules (happy-dom) out of the client graph.
    moduleBindings("client", {
      "#/editor/withDOM.ts": "./src/editor/withDOM.client.ts",
    }),
    clientAllowlist(pkg.client ?? {}),
    clientEntries({
      ...pageScripts,
      melt: "src/client/melt.ts",
      styles: "src/client/styles/styles.css",
    }),
    process.env.ANALYZE_BUNDLE !== undefined && bundleAnalyzerPlugin({ format: "md" }),
    tailwindcss(),
    devModel("/__dev/model"),
    cloudflare({ viteEnvironment: { name: "worker" } }),
    sentryCloudflareVitePlugin(),
    ...sentryMaps,
  ],
  builder: {
    // The client comes first: the worker contains the names of its files.
    async buildApp(builder) {
      await builder.build(builder.environments.client);
      await builder.build(builder.environments.worker);
    },
  },
  environments: {
    worker: { build: { sourcemap: true } },
    client: {
      build: {
        rolldownOptions: {
          output: {
            // Packages that rarely change get chunks of their own, which import no first-party
            // code, so their file names stay the same between deploys.
            codeSplitting: {
              groups: [
                // The higher priority keeps preact out of the lexical chunk, which depends on it.
                { name: "preact", test: /node_modules\/@?preact\//, priority: 1 },
                // `$initial` leaves the lexical packages of the lazy debug sidebar in its chunk.
                { name: "lexical", test: /node_modules\/@?lexical\//, tags: ["$initial"] },
              ],
            },
          },
        },
      },
    },
  },
  resolve: {
    dedupe: ["effect", "@effect/ai-openrouter"],
    // @lexical/react speaks react; preact/compat covers it.
    alias: {
      react: "preact/compat",
      "react-dom": "preact/compat",
    },
  },
  // Listens on the local network too, so a phone can open the dev server.
  server: { host: true },
});
