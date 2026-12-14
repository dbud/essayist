import { expect, layer } from "@effect/vitest";
import { Duration, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { TestClock } from "effect/testing";

import { testLayerD1 } from "#/d1/testing.ts";

import { layerAuthD1 } from "./auth_d1.ts";
import { AuthStore } from "./service.ts";
import { type SessionTokens } from "./types.ts";

const tokens: SessionTokens = {
  accessToken: "at",
  tokenType: "Bearer",
  expiresIn: 3600,
  refreshToken: "rt",
  expiresAt: 12345,
};

/** Inserts the owner of the sessions and the refresh token. */
const insertUser = SqlClient.use(
  (sql) => sql`INSERT INTO users (id, email, createdAt)
    VALUES ('user-1', 'user-1@example.com', '2026-01-01T00:00:00.000Z')`,
);

const layerTest = Layer.effectDiscard(insertUser).pipe(
  Layer.provideMerge(testLayerD1(layerAuthD1)),
);

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("a session reads as its user, and without tokens as none", () =>
    Effect.gen(function* () {
      const auth = yield* AuthStore;
      yield* auth.createSession("s1", "user-1");
      expect(yield* auth.findSessionUserId("s1")).toEqual(Option.some("user-1"));
      expect(yield* auth.findSessionTokens("s1")).toEqual(Option.none());
      expect(yield* auth.findSessionUserId("missing")).toEqual(Option.none());
      expect(yield* auth.findSessionTokens("missing")).toEqual(Option.none());
    }),
  );

  it.effect("tokens round trip", () =>
    Effect.gen(function* () {
      const auth = yield* AuthStore;
      yield* auth.createSession("s1", "user-1", tokens);
      expect(yield* auth.findSessionTokens("s1")).toEqual(
        Option.some({ userId: "user-1", tokens }),
      );
    }),
  );

  it.effect("a token blob with absent optional fields reads as unset", () =>
    Effect.gen(function* () {
      const auth = yield* AuthStore;
      yield* auth.createSession("s1", "user-1", {
        accessToken: "at",
        tokenType: undefined,
        expiresIn: undefined,
        refreshToken: undefined,
        expiresAt: 12345,
      });
      const stored = Option.getOrUndefined(yield* auth.findSessionTokens("s1"))?.tokens;
      expect(stored?.accessToken).toBe("at");
      expect(stored?.tokenType).toBeUndefined();
      expect(stored?.refreshToken).toBeUndefined();
      expect(stored?.expiresIn).toBeUndefined();
    }),
  );

  it.effect("update rewrites tokens and slides the TTL", () =>
    Effect.gen(function* () {
      const auth = yield* AuthStore;
      yield* auth.createSession("s1", "user-1", tokens);
      yield* TestClock.adjust(Duration.days(30));
      const refreshed = { ...tokens, accessToken: "at2" };
      yield* auth.updateSessionTokens("s1", refreshed);
      // 100 days after the start, 70 after the update
      yield* TestClock.adjust(Duration.days(70));
      expect(yield* auth.findSessionTokens("s1")).toEqual(
        Option.some({ userId: "user-1", tokens: refreshed }),
      );
    }),
  );

  it.effect("a session past expiry reads as missing", () =>
    Effect.gen(function* () {
      const auth = yield* AuthStore;
      yield* auth.createSession("s1", "user-1", tokens);
      yield* TestClock.adjust(Duration.days(90));
      expect(yield* auth.findSessionUserId("s1")).toEqual(Option.none());
      expect(yield* auth.findSessionTokens("s1")).toEqual(Option.none());
    }),
  );

  it.effect("delete session and refresh token upsert", () =>
    Effect.gen(function* () {
      const auth = yield* AuthStore;
      expect(yield* auth.findRefreshToken("user-1")).toEqual(Option.none());
      yield* auth.setRefreshToken("user-1", "rt-old");
      expect(yield* auth.findRefreshToken("user-1")).toEqual(Option.some("rt-old"));
      yield* auth.setRefreshToken("user-1", "rt-new");
      expect(yield* auth.findRefreshToken("user-1")).toEqual(Option.some("rt-new"));
      yield* auth.deleteRefreshToken("user-1");
      expect(yield* auth.findRefreshToken("user-1")).toEqual(Option.none());
      // deleting a token twice is fine
      yield* auth.deleteRefreshToken("user-1");

      yield* auth.createSession("s1", "user-1");
      yield* auth.deleteSession("s1");
      expect(yield* auth.findSessionUserId("s1")).toEqual(Option.none());

      // Updating the tokens of a deleted session changes nothing.
      yield* auth.updateSessionTokens("s1", tokens);
      expect(yield* auth.findSessionUserId("s1")).toEqual(Option.none());
    }),
  );

  it.effect("deleting a user deletes their sessions and refresh token", () =>
    Effect.gen(function* () {
      const auth = yield* AuthStore;
      yield* auth.createSession("s1", "user-1", tokens);
      yield* auth.setRefreshToken("user-1", "rt");
      yield* SqlClient.use((sql) => sql`DELETE FROM users WHERE id = 'user-1'`);
      expect(yield* auth.findSessionUserId("s1")).toEqual(Option.none());
      expect(yield* auth.findRefreshToken("user-1")).toEqual(Option.none());
    }),
  );
});
