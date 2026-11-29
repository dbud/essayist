import { HttpApi } from "effect/http-api";

import { adminGroup } from "./admin.ts";
import { userGroup } from "./user.ts";
import { workspaceGroup } from "./workspaces.ts";

export const api = HttpApi.make("api")
  .add(userGroup)
  .add(workspaceGroup)
  .add(adminGroup)
  .prefix("/api");
