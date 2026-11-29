import { Effect } from "effect";
import { Hono } from "hono";

import { env } from "#/env.ts";
import { pickerConfig } from "#/google/pickerConfig.ts";
import { runtime } from "#/runtime.ts";

import type { GooglePickerData } from "./data.ts";
import ImportGoogleDocsPage from "./page.tsx";

export default new Hono<{ Bindings: Cloudflare.Env }>().get("/", async (c) => {
  const e = env(c.env);
  const data: GooglePickerData = await runtime(e).runPromise(
    pickerConfig(c.get("auth-session-id")).pipe(
      Effect.map((config) => ({ error: null, config })),
      Effect.catchTag("PickerConfigError", (err) =>
        Effect.succeed({
          error: { text: err.reason, signInFixable: err.signInFixable },
          config: null,
        }),
      ),
    ),
  );
  return c.render(<ImportGoogleDocsPage data={data} />, {
    title: "import google docs",
    client: "importGoogleDocs",
    data,
  });
});
