/**
 * Import a Google Doc into a workspace: resolve the Google access token of the session, export the
 * doc as markdown, and write it under google-docs/.
 */

import { type AuthStore, type FileTooLargeError, Files, WorkspaceId } from "@essayist/core";
import { Effect, Option, Schema } from "effect";

import { getValidAccessToken } from "#/auth/token.ts";
import { GoogleConfig } from "#/env.ts";
import { exportDocAsMarkdown, type GoogleDriveError, sanitizeDocTitle } from "#/google/drive.ts";

/** The session has no Google access token that works; signing in again gets a new one. */
export class GoogleSignInError extends Schema.TaggedError<GoogleSignInError>()(
  "GoogleSignInError",
  {},
) {
  override get message() {
    return "sign in with Google again to import";
  }
}

/** The worker has no Google client credentials. */
export class GoogleNotConfiguredError extends Schema.TaggedError<GoogleNotConfiguredError>()(
  "GoogleNotConfiguredError",
  {},
) {
  override get message() {
    return "Google Docs import is not configured; set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET";
  }
}

export interface ImportGoogleDocInput {
  readonly sessionId: string;
  readonly wsId: string;
  readonly docId: string;
  readonly name?: string | undefined;
}

export function importGoogleDocFile({
  sessionId,
  wsId,
  docId,
  name,
}: ImportGoogleDocInput): Effect.Effect<
  { path: string; created: boolean },
  GoogleSignInError | GoogleNotConfiguredError | GoogleDriveError | FileTooLargeError,
  AuthStore | GoogleConfig | Files
> {
  return Effect.gen(function* () {
    const config = yield* GoogleConfig;
    const files = yield* Files;
    if (config.clientId === undefined || config.clientSecret === undefined) {
      return yield* new GoogleNotConfiguredError();
    }
    const accessToken = yield* getValidAccessToken(
      sessionId,
      config.clientId,
      config.clientSecret,
    ).pipe(Effect.catchTag("TokenRefreshError", () => Effect.fail(new GoogleSignInError())));
    if (Option.isNone(accessToken)) return yield* new GoogleSignInError();
    const markdown = yield* exportDocAsMarkdown(accessToken.value, docId).pipe(
      Effect.catchTag("GoogleDriveError", (err) =>
        Effect.fail(err.status === 401 ? new GoogleSignInError() : err),
      ),
    );
    const targetPath = `google-docs/${sanitizeDocTitle(name ?? "untitled")}`;
    const { created } = yield* files.writeAt(targetPath, markdown).pipe(
      Effect.provideService(WorkspaceId, { wsId }),
      // the cleaned title always makes a valid name
      Effect.catchTag("FilePathError", Effect.die),
    );
    return { path: targetPath, created };
  });
}
