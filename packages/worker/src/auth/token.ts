/**
 * Google token refresh for auth sessions.
 */

import { AuthStore, type SessionTokens } from "@essayist/core";
import { Clock, Effect, Option, Schema } from "effect";

/** `status` and the response body as `cause` when the endpoint rejected the refresh; otherwise the
 * failure of the request or of decoding the response. */
export class TokenRefreshError extends Schema.TaggedError<TokenRefreshError>()(
  "TokenRefreshError",
  { status: Schema.optionalKey(Schema.Number), cause: Schema.Defect() },
) {
  override get message() {
    return this.status === undefined
      ? "the Google token refresh failed"
      : `the Google token refresh failed with status ${this.status}`;
  }
}

/** Google reports the grant as permanently dead (400 invalid_grant). */
export class GrantRevokedError extends Schema.TaggedError<GrantRevokedError>()(
  "GrantRevokedError",
  { body: Schema.String },
) {
  override get message() {
    return "the Google refresh grant was revoked or expired";
  }
}

// Refresh just before the real expiry; the buffer covers a slow network.
const REFRESH_BUFFER_MS = 60_000;

const TOKEN_URL = "https://oauth2.googleapis.com/token";

/** The Google token endpoint's response to a refresh grant. */
const TokenResponse = Schema.Struct({
  access_token: Schema.NonEmptyString,
  expires_in: Schema.Number,
  refresh_token: Schema.optional(Schema.NonEmptyString),
});

function refreshRequest(
  clientId: string,
  clientSecret: string,
  refreshToken: string,
): Effect.Effect<typeof TokenResponse.Type, TokenRefreshError | GrantRevokedError> {
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: () =>
        fetch(TOKEN_URL, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: "refresh_token",
          }),
        }),
      catch: (cause) => new TokenRefreshError({ cause }),
    });
    if (!response.ok) {
      const body = yield* Effect.promise(() => response.text().catch(() => ""));
      return yield* body.includes("invalid_grant")
        ? Effect.fail(new GrantRevokedError({ body }))
        : Effect.fail(new TokenRefreshError({ status: response.status, cause: body }));
    }
    const json = yield* Effect.tryPromise({
      try: () => response.json(),
      catch: (cause) => new TokenRefreshError({ cause }),
    });
    return yield* Schema.decodeUnknownEffect(TokenResponse)(json).pipe(
      Effect.mapError((cause) => new TokenRefreshError({ cause })),
    );
  }).pipe(
    Effect.tapError((error) =>
      Effect.logError("google token refresh rejected", {
        error: error.message,
        detail: error._tag === "GrantRevokedError" ? error.body : String(error.cause),
      }),
    ),
  );
}

/**
 * A fresh access token for the session: the cached one while it is still valid, otherwise a refresh
 * via Google. None when the session has no tokens (created before the Drive scope existed) or
 * nothing valid can be produced (revoked grant, no stored refresh token).
 */
export const getValidAccessToken = (
  sessionId: string,
  clientId: string,
  clientSecret: string,
): Effect.Effect<Option.Option<string>, TokenRefreshError, AuthStore> =>
  Effect.gen(function* () {
    const auth = yield* AuthStore;
    const found = yield* auth.getSession(sessionId);
    if (Option.isNone(found)) return Option.none();
    const session = found.value;
    if (Option.isNone(session.tokens)) return Option.none();
    const tokens = session.tokens.value;

    const now = yield* Clock.currentTimeMillis;
    if (expiresAtValid(tokens, now)) return Option.some(tokens.accessToken);

    // The session-level refresh token first, the user-level store as the fallback: Google returns a
    // refresh token only on the first authorization.
    const refreshToken =
      tokens.refreshToken ?? Option.getOrUndefined(yield* auth.getRefreshToken(session.userId));
    if (refreshToken === undefined) {
      yield* Effect.logWarning("google token refresh skipped: no refresh token stored", {
        sessionId: session.id,
      });
      // The stored token is expired or inside the refresh buffer.
      return Option.none();
    }
    const fresh = yield* refreshRequest(clientId, clientSecret, refreshToken).pipe(
      Effect.catchTags({
        GrantRevokedError: () =>
          Effect.gen(function* () {
            // The grant is permanently revoked: drop the dead stored tokens.
            yield* auth.updateSessionTokens(sessionId, {
              ...tokens,
              refreshToken: undefined,
            });
            yield* auth.deleteRefreshToken(session.userId);
            yield* Effect.logWarning("google refresh token revoked; cleared stored tokens", {
              sessionId: session.id,
            });
            return undefined;
          }),
      }),
    );
    if (fresh === undefined) return Option.none();
    const nextRefreshToken = fresh.refresh_token ?? refreshToken;
    const refreshed: SessionTokens = {
      accessToken: fresh.access_token,
      tokenType: tokens.tokenType,
      expiresIn: fresh.expires_in,
      refreshToken: nextRefreshToken,
      expiresAt: now + fresh.expires_in * 1000,
    };
    yield* auth.updateSessionTokens(sessionId, refreshed);
    yield* auth.setRefreshToken(session.userId, nextRefreshToken);
    yield* Effect.logInfo("google access token refreshed", {
      sessionId: session.id,
      expiresIn: fresh.expires_in,
    });
    return Option.some(refreshed.accessToken);
  });

function expiresAtValid(tokens: SessionTokens, now: number): boolean {
  return tokens.expiresAt - now > REFRESH_BUFFER_MS;
}

/**
 * Fresh session tokens via the user-level refresh token; none without one or when Google rejects
 * the grant. A rejected refresh still signs the user in, without Google API access; a revoked grant
 * also loses the stored token.
 */
export const refreshTokensForUser = (
  userId: string,
  clientId: string,
  clientSecret: string,
): Effect.Effect<Option.Option<SessionTokens>, never, AuthStore> =>
  Effect.gen(function* () {
    const auth = yield* AuthStore;
    const stored = yield* auth.getRefreshToken(userId);
    if (Option.isNone(stored)) return Option.none();
    const refreshToken = stored.value;

    const now = yield* Clock.currentTimeMillis;
    const fresh = yield* refreshRequest(clientId, clientSecret, refreshToken).pipe(
      // A rejected grant still signs the user in, without Google API access.
      Effect.tapError(() =>
        Effect.logWarning(
          "google token refresh rejected at one-tap sign-in; continuing without Google API access",
        ),
      ),
      Effect.catchTags({
        TokenRefreshError: () => Effect.succeed(undefined),
        GrantRevokedError: () =>
          Effect.gen(function* () {
            yield* auth.deleteRefreshToken(userId);
            return undefined;
          }),
      }),
    );
    if (fresh === undefined) return Option.none();

    return Option.some<SessionTokens>({
      accessToken: fresh.access_token,
      tokenType: undefined,
      expiresIn: fresh.expires_in,
      refreshToken: fresh.refresh_token ?? refreshToken,
      expiresAt: now + fresh.expires_in * 1000,
    });
  });
