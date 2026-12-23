import { bindings, defineConfig, exports, triggers } from "cf/config";

import * as entrypoint from "./src/main.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => {
  // In development `.dev.vars` sets the value; elsewhere it is `production`, or absent.
  const local = (production?: string) =>
    mode === "development"
      ? bindings.secret()
      : production === undefined
        ? undefined
        : bindings.text(production);
  const release = process.env.SENTRY_RELEASE;

  return {
    worker: {
      name: "essayist-worker",
      compatibilityDate: "2026-10-06",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint,
      env: {
        DB: bindings.d1({ name: "essayist-db", id: "553b3689-f25b-4848-a1f4-98da845f6caf" }),
        GOOGLE_API_KEY: bindings.secret(),
        GOOGLE_APP_ID: bindings.text("444389978447"),
        GOOGLE_CLIENT_ID: bindings.text(
          "444389978447-gg68etvjp2fd00uh0t7h4hubkruojbhp.apps.googleusercontent.com",
        ),
        GOOGLE_CLIENT_SECRET: bindings.secret(),
        LOG_LEVEL: local("info"),
        SENTRY_DSN: bindings.secret(),
        // set by CI for a deploy
        SENTRY_RELEASE: release === undefined ? undefined : bindings.text(release),
        STUB_MODEL_DELAY_MS: bindings.text("5000"),
        STUB_MODEL_FAULTS: bindings.text("1"),
        DEV_MODEL_URL: local(),
        DEV_MODEL: local(),
      },
      exports: {
        ReviewRunDriver: exports.durableObject({ storage: "sqlite" }),
      },
      triggers: [triggers.scheduled({ schedule: "* * * * *" })],
      observability: { logs: { enabled: true, invocationLogs: true } },
    },
  };
});
