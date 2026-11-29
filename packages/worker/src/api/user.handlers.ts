import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { UserSession } from "#/api/sessionMiddleware.ts";

import { api } from "./api";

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
