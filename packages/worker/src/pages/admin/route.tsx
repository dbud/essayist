import { Effect, Schema } from "effect";
import { Hono } from "hono";

import { AdminConfigData } from "#/models/admin.data.ts";
import { adminConfigLoader } from "#/models/admin.loader.ts";
import { runEffect } from "#/runtime.ts";

import createModels, { AdminModelsProvider } from "./models.ts";
import Page from "./page.tsx";

export default new Hono<{ Bindings: Cloudflare.Env }>().get("/", async (c) => {
  const user = c.get("auth-user");
  if (user?.role !== "admin") {
    return c.redirect("/", 303);
  }
  const data = await runEffect(
    c.env,
    adminConfigLoader().pipe(Effect.flatMap(Schema.encodeEffect(AdminConfigData)), Effect.orDie),
  );
  return c.render(
    <AdminModelsProvider value={createModels(data)}>
      <Page />
    </AdminModelsProvider>,
    {
      title: "control panel",
      scripts: ["admin"],
      data,
    },
  );
});
