/** The emails that may sign up. A user who already exists needs no invite. */

import { Context, type Effect } from "effect";

import type { Invite } from "./types.ts";

export interface Interface {
  /** Inviting an email again keeps the first invite. */
  invite(email: string): Effect.Effect<Invite>;
  /** Returns whether there was an invite. */
  uninvite(email: string): Effect.Effect<boolean>;
  isInvited(email: string): Effect.Effect<boolean>;
  /** Oldest first. */
  listInvites(): Effect.Effect<ReadonlyArray<Invite>>;
}

export class Invites extends Context.Service<Invites, Interface>()(
  "@essayist/core/invites/Invites",
) {}
