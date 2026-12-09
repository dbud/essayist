import { Effect, Option } from "effect";

import { Workspaces } from "./service.ts";
import type { User, UserInput, Workspace } from "./types.ts";

/** Finds the user by email, or creates it. The profile of an existing user is left as it is. */
export function ensureUser(
  input: UserInput,
): Effect.Effect<{ user: User; created: boolean }, never, Workspaces> {
  return Effect.gen(function* () {
    const workspaces = yield* Workspaces;
    const found = yield* workspaces.getUserByEmail(input.email);
    if (Option.isSome(found)) return { user: found.value, created: false };
    return yield* workspaces.createUser(input).pipe(
      Effect.map((user) => ({ user, created: true })),
      // a concurrent call created the user first
      Effect.catchTag("UserEmailTakenError", () =>
        Effect.map(workspaces.getUserByEmail(input.email), (user) => ({
          user: Option.getOrThrow(user),
          created: false,
        })),
      ),
    );
  });
}

/** Finds a workspace of the user by name, or creates it. */
export function ensureWorkspace(
  name: string,
  userId: string,
): Effect.Effect<Workspace, never, Workspaces> {
  return Effect.gen(function* () {
    const workspaces = yield* Workspaces;
    const listed = yield* workspaces.listWorkspacesForUser(userId);
    const existing = listed.find(({ workspace }) => workspace.name === name);
    return existing?.workspace ?? (yield* workspaces.createWorkspace(name, userId));
  });
}
