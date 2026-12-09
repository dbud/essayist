/**
 * Finds or creates the app user for a Google profile and refreshes the stored name/picture when
 * they changed.
 */

import { ensureUser, User, type UserInput, Workspaces } from "@essayist/core";
import { Effect, Option, Schema } from "effect";

import type { UserData } from "#/app/state.ts";

export const encodeUser: (user: User) => UserData = Schema.encodeSync(User.json);

export const resolveGoogleUser = (info: UserInput): Effect.Effect<User, never, Workspaces> =>
  Effect.gen(function* () {
    const { user } = yield* ensureUser(info);
    if (
      (info.name || undefined) !== Option.getOrUndefined(user.name) ||
      (info.picture || undefined) !== Option.getOrUndefined(user.picture)
    ) {
      // the user was just read or created, so a missing one is a defect
      return yield* Effect.orDie(
        Workspaces.use((workspaces) =>
          workspaces.updateUser(user.id, { name: info.name, picture: info.picture }),
        ),
      );
    }
    return user;
  });
