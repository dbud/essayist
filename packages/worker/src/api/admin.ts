// The admin api: config entities for the control panel. Every endpoint requires the admin role,
// enforced by the admin session middleware.
import { Category, ReviewPass } from "@essayist/core";
import { Schema, Struct } from "effect";
import { HttpApiEndpoint, HttpApiError, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { AdminConfigData } from "#/models/admin.data.ts";
import { CleanupData } from "#/models/reviewRuns.data.ts";

import { ApiBadRequest, ApiConflict } from "./errors.ts";
import { AdminMiddleware } from "./sessionMiddleware.ts";

// create and update payloads are the entities without their id, which the server sets
const CategoryInput = Schema.Struct(Struct.omit(Category.json.fields, ["id"]));
// the server names a pass from its document
const ReviewPassInput = Schema.Struct({ document: Schema.String });

const IdParam = { id: Schema.NonEmptyString };

const Ok = Schema.Struct({ ok: Schema.Literal(true) });

const created = <S extends Schema.Top>(schema: S) => HttpApiSchema.status(201)(schema);

const getAdminConfig = HttpApiEndpoint.get("getAdminConfig", "/admin/config", {
  success: AdminConfigData,
});

const createCategory = HttpApiEndpoint.post("createCategory", "/admin/categories", {
  payload: CategoryInput,
  success: created(Category.json),
});

const updateCategory = HttpApiEndpoint.put("updateCategory", "/admin/categories/:id", {
  params: IdParam,
  payload: CategoryInput,
  success: Category.json,
});

const deleteCategory = HttpApiEndpoint.delete("deleteCategory", "/admin/categories/:id", {
  params: IdParam,
  success: Ok,
});

const createReviewPass = HttpApiEndpoint.post("createReviewPass", "/admin/review-passes", {
  payload: ReviewPassInput,
  success: created(ReviewPass.json),
  error: ApiBadRequest,
});

const updateReviewPass = HttpApiEndpoint.put("updateReviewPass", "/admin/review-passes/:id", {
  params: IdParam,
  payload: ReviewPassInput,
  success: ReviewPass.json,
  error: ApiBadRequest,
});

const deleteReviewPass = HttpApiEndpoint.delete("deleteReviewPass", "/admin/review-passes/:id", {
  params: IdParam,
  success: Ok,
});

const ActiveReviewPassPayload = Schema.Struct({ reviewPassId: Schema.NonEmptyString });
const ActiveReviewPassData = Schema.Struct({ activeReviewPassId: Schema.String });

const setActiveReviewPass = HttpApiEndpoint.put(
  "setActiveReviewPass",
  "/admin/active-review-pass",
  {
    payload: ActiveReviewPassPayload,
    success: ActiveReviewPassData,
    error: HttpApiError.NotFound,
  },
);

const deleteReviewRun = HttpApiEndpoint.delete("deleteReviewRun", "/admin/review-runs/:id", {
  params: IdParam,
  query: Schema.Struct({ wsId: Schema.NonEmptyString }),
  success: CleanupData,
  error: [HttpApiError.Forbidden, HttpApiError.NotFound, ApiConflict],
});

// Without versionId, clears the whole file.
const clearReviewRuns = HttpApiEndpoint.delete("clearReviewRuns", "/admin/review-runs", {
  query: Schema.Struct({
    wsId: Schema.NonEmptyString,
    fileId: Schema.NonEmptyString,
    versionId: Schema.optional(Schema.NonEmptyString),
  }),
  success: CleanupData,
  error: [HttpApiError.Forbidden, ApiConflict],
});

export const adminGroup = HttpApiGroup.make("admin")
  .add(getAdminConfig)
  .add(createCategory)
  .add(updateCategory)
  .add(deleteCategory)
  .add(createReviewPass)
  .add(updateReviewPass)
  .add(deleteReviewPass)
  .add(setActiveReviewPass)
  .add(deleteReviewRun)
  .add(clearReviewRuns)
  .middleware(AdminMiddleware);
