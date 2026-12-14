import * as D1Client from "@effect/sql-d1/D1Client";
import { DateTime, Effect, Layer, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { Invites } from "./service.ts";
import { Invite } from "./types.ts";

export const layerInvitesD1: Layer.Layer<Invites, never, D1Client.D1Client> = Layer.effect(
  Invites,
  Effect.gen(function* () {
    const client = yield* D1Client.D1Client;
    const Email = Schema.Struct({ email: Schema.String });

    // DO NOTHING would return no row, so an update that changes nothing returns the stored invite
    const upsertInvite = SqlSchema.findOne({
      Request: Invite,
      Result: Invite,
      execute: ({ email, createdAt }) =>
        client`INSERT INTO invites (email, createdAt) VALUES (${email}, ${createdAt})
        ON CONFLICT (email) DO UPDATE SET email = email
        RETURNING *`,
    });

    const deleteInvite = SqlSchema.findOneOption({
      Request: Email,
      Result: Email,
      execute: ({ email }) => client`DELETE FROM invites WHERE email = ${email} RETURNING email`,
    });

    const selectInvite = SqlSchema.findOneOption({
      Request: Email,
      Result: Email,
      execute: ({ email }) => client`SELECT email FROM invites WHERE email = ${email}`,
    });

    const selectInvites = SqlSchema.findAll({
      Request: Schema.Void,
      Result: Invite,
      execute: () => client`SELECT * FROM invites ORDER BY createdAt, rowid`,
    });

    const invite = Effect.fn("Invites.invite")(function* (email: string) {
      const createdAt = yield* DateTime.now;
      return yield* Effect.orDie(upsertInvite(new Invite({ email, createdAt })));
    });

    const uninvite = Effect.fn("Invites.uninvite")((email: string) =>
      Effect.map(Effect.orDie(deleteInvite({ email })), Option.isSome),
    );

    const isInvited = Effect.fn("Invites.isInvited")((email: string) =>
      Effect.map(Effect.orDie(selectInvite({ email })), Option.isSome),
    );

    const listInvites = Effect.fn("Invites.listInvites")(() =>
      Effect.orDie(selectInvites(undefined)),
    );

    return Invites.of({ invite, uninvite, isInvited, listInvites });
  }),
);
