import * as D1Client from "@effect/sql-d1/D1Client";
import { Effect, Layer, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { required } from "#/d1/required.ts";

import { ReviewConfig } from "./service.ts";
import { Category, ConfigMissingError, ReviewPass } from "./types.ts";

export const layerReviewConfigD1: Layer.Layer<ReviewConfig, never, D1Client.D1Client> =
  Layer.effect(
    ReviewConfig,
    Effect.gen(function* () {
      const client = yield* D1Client.D1Client;
      const selectCategory = SqlSchema.findOne({
        Request: Schema.Struct({ id: Schema.String }),
        Result: Category,
        execute: ({ id }) => client`SELECT * FROM categories WHERE id = ${id}`,
      });
      const selectCategories = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Category,
        execute: () => client`SELECT * FROM categories ORDER BY id`,
      });
      const selectCategoriesIn = SqlSchema.findAll({
        Request: Schema.Struct({ ids: Schema.Array(Schema.String) }),
        Result: Category,
        execute: ({ ids }) => client`SELECT * FROM categories WHERE ${client.in("id", ids)}`,
      });
      const upsertCategory = SqlSchema.void({
        Request: Category.insert,
        execute: (category) =>
          client`INSERT INTO categories ${client.insert([category])}
        ON CONFLICT (id) DO UPDATE SET label = excluded.label,
          description = excluded.description, severity = excluded.severity,
          color = excluded.color`,
      });

      const selectReviewPass = SqlSchema.findOne({
        Request: Schema.Struct({ id: Schema.String }),
        Result: ReviewPass,
        execute: ({ id }) => client`SELECT * FROM review_passes WHERE id = ${id}`,
      });
      const selectReviewPasses = SqlSchema.findAll({
        Request: Schema.Void,
        Result: ReviewPass,
        execute: () => client`SELECT * FROM review_passes ORDER BY id`,
      });
      // leaves the active flag as it is
      const upsertReviewPass = SqlSchema.void({
        Request: ReviewPass.insert,
        execute: (pass) =>
          client`INSERT INTO review_passes ${client.insert([pass])}
        ON CONFLICT (id) DO UPDATE SET name = excluded.name`,
      });
      const selectActiveReviewPass = SqlSchema.findOneOption({
        Request: Schema.Void,
        Result: Schema.Struct({ id: Schema.String }),
        execute: () => client`SELECT id FROM review_passes WHERE active = 1`,
      });

      const missing = (what: string) => () => new ConfigMissingError({ what });

      const getCategory = Effect.fn("ReviewConfig.getCategory")((id: string) =>
        required(selectCategory({ id }), missing(`category "${id}"`)),
      );
      const getCategories = Effect.fn("ReviewConfig.getCategories")(function* (
        ids: readonly string[],
      ) {
        if (ids.length === 0) return [];
        const found = yield* Effect.orDie(selectCategoriesIn({ ids }));
        const byId = new Map(found.map((category) => [category.id, category]));
        const absent = ids.filter((id) => !byId.has(id));
        if (absent.length > 0) {
          const what = `categories ${absent.map((id) => `"${id}"`).join(", ")}`;
          return yield* new ConfigMissingError({ what });
        }
        return ids.flatMap((id) => byId.get(id) ?? []);
      });
      const saveCategory = Effect.fn("ReviewConfig.saveCategory")((category: Category) =>
        Effect.orDie(upsertCategory(category)),
      );
      const deleteCategory = Effect.fn("ReviewConfig.deleteCategory")((id: string) =>
        Effect.asVoid(Effect.orDie(client`DELETE FROM categories WHERE id = ${id}`)),
      );
      const listCategories = Effect.fn("ReviewConfig.listCategories")(() =>
        Effect.orDie(selectCategories(undefined)),
      );

      const getReviewPass = Effect.fn("ReviewConfig.getReviewPass")((id: string) =>
        required(selectReviewPass({ id }), missing(`review pass "${id}"`)),
      );
      const saveReviewPass = Effect.fn("ReviewConfig.saveReviewPass")((pass: ReviewPass) =>
        Effect.orDie(upsertReviewPass(pass)),
      );
      const deleteReviewPass = Effect.fn("ReviewConfig.deleteReviewPass")((id: string) =>
        Effect.asVoid(Effect.orDie(client`DELETE FROM review_passes WHERE id = ${id}`)),
      );
      const listReviewPasses = Effect.fn("ReviewConfig.listReviewPasses")(() =>
        Effect.orDie(selectReviewPasses(undefined)),
      );

      const findActiveReviewPassId = Effect.fn("ReviewConfig.findActiveReviewPassId")(() =>
        Effect.map(
          Effect.orDie(selectActiveReviewPass(undefined)),
          Option.map(({ id }) => id),
        ),
      );

      // a single batch, so a reader never sees two active passes, or none while switching
      const setActiveReviewPass = Effect.fn("ReviewConfig.setActiveReviewPass")(function* (
        reviewPassId: string,
      ) {
        const [, activated] = yield* Effect.orDie(
          client.batch([
            client`UPDATE review_passes SET active = 0 WHERE active = 1 AND id <> ${reviewPassId}
            AND EXISTS (SELECT 1 FROM review_passes WHERE id = ${reviewPassId})`,
            client`UPDATE review_passes SET active = 1 WHERE id = ${reviewPassId} RETURNING id`,
          ]),
        );
        return activated.length > 0;
      });

      const clearActiveReviewPass = Effect.fn("ReviewConfig.clearActiveReviewPass")(() =>
        Effect.asVoid(Effect.orDie(client`UPDATE review_passes SET active = 0 WHERE active = 1`)),
      );

      return ReviewConfig.of({
        getCategory,
        getCategories,
        saveCategory,
        deleteCategory,
        listCategories,
        getReviewPass,
        saveReviewPass,
        deleteReviewPass,
        listReviewPasses,
        findActiveReviewPassId,
        setActiveReviewPass,
        clearActiveReviewPass,
      });
    }),
  );
