import {
  agentflowDefinition,
  buildReviewGraph,
  Category,
  ModelPool,
  Prompt,
  randomId,
  resolveReviewPass,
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
      createModelPool: (req) => {
        const pool = new ModelPool({ ...req.payload, id: randomId() });
        return config.saveModelPool(pool).pipe(Effect.as(pool));
      },
      updateModelPool: (req) => {
        const pool = new ModelPool({ ...req.payload, id: req.params.id });
        return config.saveModelPool(pool).pipe(Effect.as(pool));
      },
      deleteModelPool: (req) => config.deleteModelPool(req.params.id).pipe(Effect.as(OK)),
      createPrompt: (req) => config.savePrompt(req.payload).pipe(Effect.as(req.payload)),
      updatePrompt: (req) => {
        const prompt = new Prompt({ body: req.payload.body, key: req.params.key });
        return config.savePrompt(prompt).pipe(Effect.as(prompt));
      },
      deletePrompt: (req) => config.deletePrompt(req.params.key).pipe(Effect.as(OK)),
      createReviewPass: (req) => {
        const pass = new ReviewPass({ ...req.payload, id: randomId() });
        return config.saveReviewPass(pass).pipe(Effect.as(pass));
      },
      updateReviewPass: (req) => {
        const pass = new ReviewPass({ ...req.payload, id: req.params.id });
        return config.saveReviewPass(pass).pipe(Effect.as(pass));
      },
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
      getPassGraph: (req) =>
        Effect.gen(function* () {
          const pass = yield* config
            .getReviewPass(req.params.id)
            .pipe(
              Effect.catchTag("ConfigMissingError", () => Effect.fail(new HttpApiError.NotFound())),
            );
          const resolved = yield* resolveReviewPass(pass).pipe(
            Effect.provideService(ReviewConfig, config),
            Effect.catchTags({
              ConfigMissingError: (err) => Effect.fail(new ApiBadRequest({ message: err.message })),
              ConfigInvalidError: (err) => Effect.fail(new ApiBadRequest({ message: err.message })),
            }),
          );
          const { graph } = yield* buildReviewGraph(resolved).pipe(
            Effect.catchTag("FlowGraphError", (err) =>
              Effect.fail(new ApiBadRequest({ message: err.message })),
            ),
          );
          return {
            name: pass.name,
            nodes: graph.nodes.map((node) => ({ id: node.id, kind: node.kind })),
            edges: graph.nodes.flatMap((node) =>
              node.dependsOn.map((dep) => ({ from: dep, to: node.id })),
            ),
            definition: agentflowDefinition(graph),
          };
        }),
    });
  }),
);
