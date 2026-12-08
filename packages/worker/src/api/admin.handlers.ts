import {
  Category,
  randomId,
  readPass,
  ReviewConfig,
  ReviewPass,
  ReviewRuns,
  WorkspaceId,
  Workspaces,
} from "@essayist/core";
import { Effect } from "effect";
import { HttpApiBuilder, HttpApiError } from "effect/http-api";

import { adminConfigLoader } from "#/models/admin.loader.ts";

import { api } from "./api.ts";
import { ApiBadRequest, ApiConflict } from "./errors.ts";
import { UserSession } from "./sessionMiddleware.ts";

export const adminHandlers = HttpApiBuilder.group(
  api,
  "admin",
  Effect.fn(function* (handlers) {
    const config = yield* ReviewConfig;
    const runs = yield* ReviewRuns;
    const workspacesStore = yield* Workspaces;
    const OK = { ok: true as const };
    const savePass = (id: string, document: string) =>
      Effect.gen(function* () {
        const checked = yield* Effect.fromResult(readPass(document)).pipe(
          Effect.mapError((error) => new ApiBadRequest({ message: error.message })),
        );
        const pass = new ReviewPass({ id, name: checked.document.name, document });
        yield* config.saveReviewPass(pass);
        return pass;
      });
    const requireAccess = (wsId: string) =>
      Effect.gen(function* () {
        const { user } = yield* UserSession;
        const allowed = yield* Effect.orDie(workspacesStore.hasAccess(wsId, user.id));
        if (!allowed) {
          return yield* Effect.fail(new HttpApiError.Forbidden());
        }
      });

    return handlers.handleAll({
      getAdminConfig: () => adminConfigLoader().pipe(Effect.provideService(ReviewConfig, config)),
      createCategory: (req) => {
        const category = new Category({ ...req.payload, id: randomId() });
        return config.saveCategory(category).pipe(Effect.as(category));
      },
      updateCategory: (req) => {
        const category = new Category({ ...req.payload, id: req.params.id });
        return config.saveCategory(category).pipe(Effect.as(category));
      },
      deleteCategory: (req) => config.deleteCategory(req.params.id).pipe(Effect.as(OK)),
      createReviewPass: (req) => savePass(randomId(), req.payload.document),
      updateReviewPass: (req) => savePass(req.params.id, req.payload.document),
      deleteReviewPass: (req) => config.deleteReviewPass(req.params.id).pipe(Effect.as(OK)),
      setActiveReviewPass: (req) =>
        Effect.gen(function* () {
          const { reviewPassId } = req.payload;
          if (!(yield* config.setActiveReviewPass(reviewPassId))) {
            return yield* Effect.fail(new HttpApiError.NotFound());
          }
          return { activeReviewPassId: reviewPassId };
        }),
      deleteReviewRun: (req) =>
        Effect.gen(function* () {
          const { wsId } = req.query;
          yield* requireAccess(wsId);
          yield* runs.deleteRun(req.params.id).pipe(
            Effect.provideService(WorkspaceId, { wsId }),
            Effect.catchTags({
              ReviewRunMissingError: () => Effect.fail(new HttpApiError.NotFound()),
              ReviewRunActiveError: (err) => Effect.fail(new ApiConflict({ message: err.message })),
            }),
          );
          return { runs: 1 };
        }),
      clearReviewRuns: (req) =>
        Effect.gen(function* () {
          const { wsId, fileId, versionId } = req.query;
          yield* requireAccess(wsId);
          const deleted = yield* runs.deleteRuns(fileId, versionId).pipe(
            Effect.provideService(WorkspaceId, { wsId }),
            Effect.catchTag("ReviewRunActiveError", (err) =>
              Effect.fail(new ApiConflict({ message: err.message })),
            ),
          );
          return { runs: deleted };
        }),
    });
  }),
);
