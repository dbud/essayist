import { CommandError } from "@essayist/cli";
import { Invites, pluralize } from "@essayist/core";
import { Console, DateTime, Effect } from "effect";
import { Argument, Command } from "effect/cli";

export const invite = Command.make(
  "invite",
  { email: Argument.String("email") },
  Effect.fn("invite")(function* ({ email }) {
    const invited = yield* Invites.use((invites) => invites.invite(email));
    yield* Console.log(`invited ${invited.email} on ${DateTime.formatIso(invited.createdAt)}`);
  }),
).pipe(Command.withDescription("Let an email sign up."));

export const uninvite = Command.make(
  "uninvite",
  { email: Argument.String("email") },
  Effect.fn("uninvite")(function* ({ email }) {
    const removed = yield* Invites.use((invites) => invites.uninvite(email));
    if (!removed) return yield* new CommandError({ message: `no invite for ${email}` });
    yield* Console.log(`uninvited ${email}`);
  }),
).pipe(
  Command.withDescription(
    "Remove the invite of an email. A user who already signed up keeps access.",
  ),
);

export const listInvites = Command.make(
  "list-invites",
  {},
  Effect.fn("list-invites")(function* () {
    const listed = yield* Invites.use((invites) => invites.listInvites());
    for (const { email, createdAt } of listed) {
      yield* Console.log(`${email.padEnd(32)}  ${DateTime.formatIso(createdAt)}`);
    }
    yield* Console.error(`(${listed.length} ${pluralize(listed.length, "invite", "invites")})`);
  }),
).pipe(Command.withDescription("List the invited emails, oldest first."));
