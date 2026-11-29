import { HttpApi } from "effect/http-api";

import { adminGroup } from "./admin";
import { userGroup } from "./user";
import { workspaceGroup } from "./workspaces";

export const api = HttpApi.make("api")
  .add(userGroup)
  .add(workspaceGroup)
  .add(adminGroup)
  .prefix("/api");
