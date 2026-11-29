import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { api } from "./api.ts";
import { UserSession } from "./sessionMiddleware.ts";

export const userHandlers = HttpApiBuilder.group(
  api,
  "user",
  // oxlint-disable-next-line eslint/require-yield -- only registers handlers, nothing to yield
  Effect.fn(function* (handlers) {
    return handlers.handleAll({
      getUser: () => Effect.map(UserSession, ({ user }) => user),
    });
  }),
);
