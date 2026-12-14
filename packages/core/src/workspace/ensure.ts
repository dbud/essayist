import { Effect, Option } from "effect";

import { Workspaces } from "./service.ts";
import type { UserInput } from "./types.ts";

/** Finds the user by email, or creates it. The profile of an existing user is left as it is. */
export const ensureUser = Effect.fn("ensureUser")(function* (input: UserInput) {
  const workspaces = yield* Workspaces;
  const found = yield* workspaces.findUserByEmail(input.email);
  if (Option.isSome(found)) return { user: found.value, created: false };
  return yield* workspaces.createUser(input).pipe(
    Effect.map((user) => ({ user, created: true })),
    // a concurrent call created the user first, so it exists
    Effect.catchTag("UserEmailTakenError", () =>
      workspaces.findUserByEmail(input.email).pipe(
        Effect.flatMap(Effect.fromOption),
        Effect.orDie,
        Effect.map((user) => ({ user, created: false })),
      ),
    ),
  );
});

/** Finds a workspace of the user by name, or creates it. */
export const ensureWorkspace = Effect.fn("ensureWorkspace")(function* (
  name: string,
  userId: string,
) {
  const workspaces = yield* Workspaces;
  const listed = yield* workspaces.listWorkspacesForUser(userId);
  const existing = listed.find(({ workspace }) => workspace.name === name);
  return existing?.workspace ?? (yield* workspaces.createWorkspace(name, userId));
});
