import {
  type AuthStore,
  type DraftStaleError,
  type FileExistsError,
  type FilePathError,
  Files,
  type FileTooLargeError,
  Marks,
  type ModelClient,
  resolveActiveReviewPass,
  type Role,
  ReviewConfig,
  ReviewPacing,
  ReviewRuns,
  TraceEvents,
  UserState,
  WorkspaceId,
  Workspaces,
} from "@essayist/core";
import { Effect, Option } from "effect";
import { HttpApiBuilder, HttpApiError } from "effect/http-api";

import { UserSession } from "#/api/sessionMiddleware.ts";
import type { GoogleConfig } from "#/env.ts";
import { importGoogleDocFile } from "#/google/docsImport.ts";
import { fileContentLoader } from "#/models/fileContent.loader.ts";
import { fileTreeLoader } from "#/models/fileTree.loader.ts";
import { fileVersionsLoader } from "#/models/fileVersions.loader.ts";
import { latestReviewLoader } from "#/models/latestReview.loader.ts";
import { reviewRunsLoader } from "#/models/reviewRuns.loader.ts";
import { workspacesLoader } from "#/models/workspaces.loader.ts";
import { RunDrivers } from "#/reviews/runDrivers.ts";

import { api } from "./api";
import { ApiBadRequest, ApiConflict, ApiFailure, ApiTooLarge } from "./errors";

const ALREADY_REVIEWING = "A review is already running on this file.";

export const workspaceHandlers = HttpApiBuilder.group(
  api,
  "workspaces",
  Effect.fn(function* (handlers) {
    const stores = yield* Effect.context<
      | Workspaces
      | UserState
      | Files
      | AuthStore
      | GoogleConfig
      | ReviewConfig
      | ReviewRuns
      | ReviewPacing
      | TraceEvents
      | Marks
      | ModelClient
      | RunDrivers
    >();
    const workspacesStore = yield* Workspaces;
    const userState = yield* UserState;
    const files = yield* Files;

    const requireAccess = (wsId: string, userId: string, role?: Role) =>
      Effect.gen(function* () {
        const allowed = yield* Effect.orDie(workspacesStore.hasAccess(wsId, userId, role));
        if (!allowed) {
          return yield* Effect.fail(new HttpApiError.Forbidden());
        }
      });

    const requireNoRunningReview = (fileId: string) =>
      ReviewRuns.use((store) => store.listRuns(fileId)).pipe(
        Effect.flatMap((runs) =>
          runs.some((run) => run.status === "running")
            ? Effect.fail(new ApiConflict({ message: ALREADY_REVIEWING }))
            : Effect.void,
        ),
      );

    const notFound = () => Effect.fail(new HttpApiError.NotFound());
    const tooLarge = (error: FileTooLargeError) =>
      Effect.fail(new ApiTooLarge({ message: error.message }));
    const badPath = (error: FilePathError) =>
      Effect.fail(new ApiBadRequest({ message: error.message }));
    const conflict = (error: DraftStaleError | FileExistsError) =>
      Effect.fail(new ApiConflict({ message: error.message }));
    const failure = (error: { readonly message: string }) =>
      Effect.fail(new ApiFailure({ message: error.message }));

    return handlers.handleAll({
      getWorkspaces: () =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          return yield* workspacesLoader(user.id).pipe(Effect.provide(stores));
        }),
      selectWorkspace: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId } = req.payload;
          yield* requireAccess(wsId, user.id);
          yield* userState.setSelectedWorkspace(user.id, wsId);
        }),
      createWorkspace: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          return yield* workspacesStore.createWorkspace(req.payload.name, user.id);
        }),
      deleteWorkspace: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId } = req.query;
          yield* requireAccess(wsId, user.id, "owner");
          const deleted = yield* workspacesStore.deleteWorkspace(wsId, user.id);
          if (!deleted) {
            return yield* Effect.fail(new HttpApiError.NotFound());
          }
        }),
      getFiles: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          yield* requireAccess(req.query.wsId, user.id);
          return yield* fileTreeLoader(user.id, req.query.wsId).pipe(Effect.provide(stores));
        }),
      selectFile: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId } = req.payload;
          yield* requireAccess(wsId, user.id);
          yield* userState.setSelectedFile(user.id, wsId, fileId);
        }),
      removeFile: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId } = req.query;
          yield* requireAccess(wsId, user.id);
          // a running review reads the file to the end, so it is waited for
          yield* requireNoRunningReview(fileId);
          yield* files.remove(fileId, user.id);
        }).pipe(
          Effect.provideService(WorkspaceId, { wsId: req.query.wsId }),
          Effect.provide(stores),
          Effect.catchTag("FileMissingError", notFound),
        ),
      renameFile: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId, path } = req.payload;
          yield* requireAccess(wsId, user.id);
          return yield* files.rename(fileId, path);
        }).pipe(
          Effect.provideService(WorkspaceId, { wsId: req.payload.wsId }),
          Effect.catchTags({
            FileMissingError: notFound,
            FileExistsError: conflict,
            FilePathError: badPath,
          }),
        ),
      getFileContent: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId, versionId } = req.query;
          yield* requireAccess(wsId, user.id);
          return yield* fileContentLoader(wsId, fileId, versionId).pipe(
            Effect.provide(stores),
            Effect.catchTag("FileMissingError", notFound),
          );
        }),
      getFileVersions: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId } = req.query;
          yield* requireAccess(wsId, user.id);
          return yield* fileVersionsLoader(wsId, fileId).pipe(
            Effect.provide(stores),
            Effect.catchTag("FileMissingError", notFound),
          );
        }),
      saveFileDraft: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId, baseVersionId, content } = req.payload;
          yield* requireAccess(wsId, user.id);
          return yield* files.writeDraft(fileId, baseVersionId, content);
        }).pipe(
          Effect.provideService(WorkspaceId, { wsId: req.payload.wsId }),
          Effect.catchTags({
            FileMissingError: notFound,
            DraftStaleError: conflict,
            FileTooLargeError: tooLarge,
          }),
        ),
      promoteFileDraft: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId } = req.payload;
          yield* requireAccess(wsId, user.id);
          const { version } = yield* files.promoteDraft(fileId);
          return version;
        }).pipe(
          Effect.provideService(WorkspaceId, { wsId: req.payload.wsId }),
          Effect.catchTag("FileMissingError", notFound),
        ),
      createFile: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, path, content, fileId } = req.payload;
          yield* requireAccess(wsId, user.id);
          const created = yield* files.createAt(path, content, fileId);
          return { ...created, created: true };
        }).pipe(
          Effect.provideService(WorkspaceId, { wsId: req.payload.wsId }),
          Effect.catchTags({
            FileExistsError: conflict,
            FilePathError: badPath,
            FileTooLargeError: tooLarge,
          }),
        ),
      upsertFile: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, path, content } = req.payload;
          yield* requireAccess(wsId, user.id);
          return yield* files.writeAt(path, content);
        }).pipe(
          Effect.provideService(WorkspaceId, { wsId: req.payload.wsId }),
          Effect.catchTags({ FilePathError: badPath, FileTooLargeError: tooLarge }),
        ),
      importGoogleDoc: (req) =>
        Effect.gen(function* () {
          const { user, sessionId } = yield* UserSession;
          const { wsId, docId, name } = req.payload;
          yield* requireAccess(wsId, user.id);
          return yield* importGoogleDocFile({ sessionId, wsId, docId, name }).pipe(
            Effect.provide(stores),
            Effect.catchTags({
              // the client asks for a fresh sign-in, so a single prompt covers every document
              GoogleSignInError: () => Effect.fail(new HttpApiError.Unauthorized({})),
              GoogleNotConfiguredError: failure,
              GoogleDriveError: failure,
              FileTooLargeError: tooLarge,
            }),
          );
        }),
      getReviewRuns: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId } = req.query;
          yield* requireAccess(wsId, user.id);
          return yield* reviewRunsLoader(wsId, fileId).pipe(Effect.provide(stores));
        }),
      getLatestReview: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId, versionId } = req.query;
          yield* requireAccess(wsId, user.id);
          return yield* latestReviewLoader(wsId, fileId, versionId).pipe(
            Effect.provide(stores),
            Effect.catchTag("FileMissingError", notFound),
          );
        }),
      startReview: (req) =>
        Effect.gen(function* () {
          const { user } = yield* UserSession;
          const { wsId, fileId } = req.payload;
          yield* requireAccess(wsId, user.id);
          // checked before the draft is saved, so a refused request saves no version; createRun
          // catches a concurrent start
          yield* requireNoRunningReview(fileId);
          const pass = yield* resolveActiveReviewPass.pipe(
            Effect.catchTags({ ConfigMissingError: failure, ConfigInvalidError: failure }),
          );
          if (Option.isNone(pass)) {
            return yield* Effect.fail(
              new ApiFailure({ message: "No active review pass configured." }),
            );
          }
          // the review reads the latest text, so the draft is saved as a version first
          const { version } = yield* files.promoteDraft(fileId);
          const run = yield* ReviewRuns.use((runs) =>
            runs.createRun({ fileId, versionId: version.id, reviewPassId: pass.value.pass.id }),
          ).pipe(
            Effect.catchTags({
              // the version was just saved
              FileMissingError: Effect.die,
              ReviewRunActiveError: () =>
                Effect.fail(new ApiConflict({ message: ALREADY_REVIEWING })),
            }),
          );
          yield* RunDrivers.use((drivers) => drivers.wake({ runId: run.id, wsId }));
          return run;
        }).pipe(
          Effect.provideService(WorkspaceId, { wsId: req.payload.wsId }),
          Effect.provide(stores),
          Effect.catchTag("FileMissingError", notFound),
        ),
    });
  }),
);
