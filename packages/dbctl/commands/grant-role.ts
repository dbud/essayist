import { CommandError } from "@essayist/cli";
import { USER_ROLES, Workspaces } from "@essayist/core";
import { Console, Effect, Option } from "effect";
import { Argument, Command } from "effect/cli";

export const grantRole = Command.make(
  "grant-role",
  {
    emailOrId: Argument.String("emailOrId"),
    role: Argument.Literals("role", USER_ROLES),
  },
  Effect.fn("grant-role")(function* ({ emailOrId, role }) {
    const workspaces = yield* Workspaces;
    const byEmail = yield* workspaces.findUserByEmail(emailOrId);
    const found = Option.isSome(byEmail) ? byEmail : yield* workspaces.findUser(emailOrId);
    if (Option.isNone(found)) {
      return yield* new CommandError({ message: `no user matching "${emailOrId}"` });
    }
    const user = yield* workspaces.setUserRole(found.value.id, role);
    yield* Console.log(`granted ${role} to ${user.email} (${user.id})`);
  }),
).pipe(Command.withDescription("Set the site-wide role of a user."));
