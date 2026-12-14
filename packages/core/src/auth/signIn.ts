import { Effect, ErrorReporter, Option, Schema } from "effect";

import { Invites } from "#/invites/service.ts";
import { ensureUser } from "#/workspace/ensure.ts";
import { Workspaces } from "#/workspace/service.ts";
import type { User, UserInput, UserProfile } from "#/workspace/types.ts";

export class NotInvitedError extends Schema.TaggedError<NotInvitedError>()("NotInvitedError", {
  email: Schema.String,
}) {
  override readonly [ErrorReporter.ignore] = true;

  override get message() {
    return `${this.email} is not invited`;
  }
}

/**
 * Finds the user with the email of a sign-in and updates their name and picture. An email without a
 * user gets a new one only when it's invited.
 */
export const signInUser = Effect.fn("signInUser")(function* (input: UserInput) {
  const workspaces = yield* Workspaces;
  const found = yield* workspaces.findUserByEmail(input.email);
  if (Option.isNone(found)) {
    const invited = yield* Invites.use((invites) => invites.isInvited(input.email));
    if (!invited) return yield* new NotInvitedError({ email: input.email });
    return (yield* ensureUser(input)).user;
  }
  const user = found.value;
  if (sameProfile(user, input)) return user;
  // the user was just read, so a missing one is a defect
  return yield* Effect.orDie(
    workspaces.updateUser(user.id, { name: input.name, picture: input.picture }),
  );
});

const sameProfile = (user: User, { name, picture }: UserProfile) =>
  (name || undefined) === Option.getOrUndefined(user.name) &&
  (picture || undefined) === Option.getOrUndefined(user.picture);
