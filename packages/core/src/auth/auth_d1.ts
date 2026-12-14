import * as D1Client from "@effect/sql-d1/D1Client";
import { Cause, DateTime, Duration, Effect, Layer, Option, Schema } from "effect";
import { SqlModel, SqlSchema } from "effect/sql";
import { SqlClient } from "effect/sql/SqlClient";

import { AuthStore } from "./service.ts";
import { AuthRefreshToken, AuthSession, SessionTokens } from "./types.ts";

// Idle session lifetime; re-applied at every token refresh.
const SESSION_TTL = Duration.days(90);

export const layerAuthD1: Layer.Layer<AuthStore, never, D1Client.D1Client | SqlClient> =
  Layer.effect(
    AuthStore,
    Effect.gen(function* () {
      const client = yield* D1Client.D1Client;
      const upsertRefreshTokenRow = SqlSchema.void({
        Request: AuthRefreshToken.insert,
        execute: ({ userId, refreshToken, updatedAt }) =>
          client`INSERT INTO auth_refresh_token ${client.insert([{ userId, refreshToken, updatedAt }])}
        ON CONFLICT (userId) DO UPDATE SET
          refreshToken = excluded.refreshToken,
          updatedAt = excluded.updatedAt`,
      });

      // expiresAt is stored in a single ISO format, so comparing it as text compares the times
      const LiveSessionRequest = Schema.Struct({
        id: Schema.String,
        now: Schema.DateTimeUtcFromString,
      });
      const selectSessionUser = SqlSchema.findOneOption({
        Request: LiveSessionRequest,
        Result: Schema.Struct({ userId: Schema.String }),
        execute: ({ id, now }) =>
          client`SELECT userId FROM auth_session WHERE id = ${id} AND expiresAt > ${now}`,
      });
      const selectSessionTokens = SqlSchema.findOneOption({
        Request: LiveSessionRequest,
        Result: Schema.Struct({
          userId: Schema.String,
          tokens: Schema.OptionFromNullOr(Schema.fromJsonString(SessionTokens)),
        }),
        execute: ({ id, now }) =>
          client`SELECT userId, tokens FROM auth_session WHERE id = ${id} AND expiresAt > ${now}`,
      });

      const sessions = yield* SqlModel.makeRepository(AuthSession, {
        tableName: "auth_session",
        spanPrefix: "AuthSession",
        idColumn: "id",
      });
      const refreshTokens = yield* SqlModel.makeRepository(AuthRefreshToken, {
        tableName: "auth_refresh_token",
        spanPrefix: "AuthRefreshToken",
        idColumn: "userId",
      });

      const createSession = Effect.fn("AuthStore.createSession")(function* (
        id: string,
        userId: string,
        tokens?: SessionTokens,
      ) {
        const expiresAt = DateTime.addDuration(yield* DateTime.now, SESSION_TTL);
        yield* Effect.orDie(sessions.insertVoid({ id, userId, expiresAt, tokens }));
      });

      const findSessionUserId = Effect.fn("AuthStore.findSessionUserId")(function* (id: string) {
        const found = yield* Effect.orDie(selectSessionUser({ id, now: yield* DateTime.now }));
        return Option.map(found, ({ userId }) => userId);
      });

      const findSessionTokens = Effect.fn("AuthStore.findSessionTokens")(function* (id: string) {
        const found = yield* Effect.orDie(selectSessionTokens({ id, now: yield* DateTime.now }));
        return Option.flatMap(found, ({ userId, tokens }) =>
          Option.map(tokens, (value) => ({ userId, tokens: value })),
        );
      });

      const updateSessionTokens = Effect.fn("AuthStore.updateSessionTokens")(function* (
        id: string,
        tokens: SessionTokens,
      ) {
        const expiresAt = DateTime.addDuration(yield* DateTime.now, SESSION_TTL);
        yield* sessions.update({ id, expiresAt, tokens }).pipe(
          // a sign-out in another tab or device can delete the session while a google refresh is in
          // flight: updating the missing row is the no-op
          Effect.catchDefect((defect) =>
            Cause.isNoSuchElementError(defect) ? Effect.void : Effect.die(defect),
          ),
          Effect.orDie,
        );
      });

      const deleteSession = Effect.fn("AuthStore.deleteSession")((id: string) =>
        Effect.orDie(sessions.delete(id)),
      );

      const setRefreshToken = Effect.fn("AuthStore.setRefreshToken")(function* (
        userId: string,
        refreshToken: string,
      ) {
        const updatedAt = yield* DateTime.now;
        yield* Effect.orDie(upsertRefreshTokenRow({ userId, refreshToken, updatedAt }));
      });

      const findRefreshToken = Effect.fn("AuthStore.findRefreshToken")((userId: string) =>
        refreshTokens.findById(userId).pipe(
          Effect.map((row) => Option.some(row.refreshToken)),
          Effect.catchTag("NoSuchElementError", () => Effect.succeed(Option.none())),
          Effect.orDie,
        ),
      );

      const deleteRefreshToken = Effect.fn("AuthStore.deleteRefreshToken")((userId: string) =>
        Effect.orDie(refreshTokens.delete(userId)),
      );

      return AuthStore.of({
        createSession,
        findSessionUserId,
        findSessionTokens,
        updateSessionTokens,
        deleteSession,
        setRefreshToken,
        findRefreshToken,
        deleteRefreshToken,
      });
    }).pipe(Effect.orDie),
  );
