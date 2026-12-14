import { layer } from "@effect/vitest";
import { assertEquals } from "@std/assert";
import { Effect, Option } from "effect";

import { testLayerD1 } from "#/d1/testing.ts";

import { layerReviewConfigD1 } from "./config_d1.ts";
import { ReviewConfig } from "./service.ts";
import { category } from "./testing.ts";
import { type ConfigMissingError, ReviewPass } from "./types.ts";

/** The `what` of the ConfigMissingError a lookup fails with. */
const missing = <A, R>(lookup: Effect.Effect<A, ConfigMissingError, R>) =>
  Effect.map(Effect.flip(lookup), (error) => error.what);

const pass = (id: string, name = "Pass") => new ReviewPass({ id, name, document: `name: ${name}` });

layer(testLayerD1(layerReviewConfigD1), { buildPerTest: true })((it) => {
  it.effect("ReviewConfig -- saves, reads back, replaces and deletes each kind", () =>
    Effect.gen(function* () {
      const config = yield* ReviewConfig;
      yield* config.saveCategory(category({ id: "c", label: "C", color: "teal" }));
      yield* config.saveReviewPass(pass("r"));

      const saved = yield* config.getCategory("c");
      assertEquals([saved.color, saved.description], [Option.some("teal"), Option.none()]);
      assertEquals((yield* config.getReviewPass("r")).name, "Pass");

      yield* config.saveCategory(category({ id: "c", label: "Renamed" }));
      assertEquals((yield* config.getCategory("c")).label, "Renamed");

      yield* config.deleteCategory("c");
      yield* config.deleteReviewPass("r");
      assertEquals(
        [yield* missing(config.getCategory("c")), yield* missing(config.getReviewPass("r"))],
        ['category "c"', 'review pass "r"'],
      );
    }),
  );

  it.effect("ReviewConfig -- lists are ordered by id", () =>
    Effect.gen(function* () {
      const config = yield* ReviewConfig;
      yield* config.saveCategory(category({ id: "b", label: "B" }));
      yield* config.saveCategory(category({ id: "a", label: "A" }));
      yield* config.saveReviewPass(pass("z"));
      yield* config.saveReviewPass(pass("y"));
      assertEquals(
        (yield* config.listCategories()).map((found) => found.id),
        ["a", "b"],
      );
      assertEquals(
        (yield* config.listReviewPasses()).map((found) => found.id),
        ["y", "z"],
      );
    }),
  );

  it.effect("ReviewConfig -- getCategories keeps the order, and names every missing id", () =>
    Effect.gen(function* () {
      const config = yield* ReviewConfig;
      yield* config.saveCategory(category({ id: "a", label: "A" }));
      yield* config.saveCategory(category({ id: "b", label: "B" }));
      assertEquals(
        (yield* config.getCategories(["b", "a"])).map((found) => found.id),
        ["b", "a"],
      );
      assertEquals(
        yield* missing(config.getCategories(["b", "ghost", "a", "gone"])),
        'categories "ghost", "gone"',
      );
      assertEquals(yield* config.getCategories([]), []);
    }),
  );

  it.effect("ReviewConfig -- a single pass is active at a time", () =>
    Effect.gen(function* () {
      const config = yield* ReviewConfig;
      yield* config.saveReviewPass(pass("a"));
      yield* config.saveReviewPass(pass("b"));
      assertEquals(yield* config.findActiveReviewPassId(), Option.none());

      assertEquals(yield* config.setActiveReviewPass("a"), true);
      assertEquals(yield* config.setActiveReviewPass("b"), true);
      assertEquals(yield* config.findActiveReviewPassId(), Option.some("b"));

      // a missing pass leaves the active one as it is
      assertEquals(yield* config.setActiveReviewPass("ghost"), false);
      assertEquals(yield* config.findActiveReviewPassId(), Option.some("b"));

      yield* config.clearActiveReviewPass();
      assertEquals(yield* config.findActiveReviewPassId(), Option.none());
    }),
  );

  it.effect("ReviewConfig -- saving the active pass keeps it; deleting it leaves none", () =>
    Effect.gen(function* () {
      const config = yield* ReviewConfig;
      yield* config.saveReviewPass(pass("a"));
      yield* config.setActiveReviewPass("a");
      yield* config.saveReviewPass(pass("a", "Renamed"));
      assertEquals(yield* config.findActiveReviewPassId(), Option.some("a"));
      yield* config.deleteReviewPass("a");
      assertEquals(yield* config.findActiveReviewPassId(), Option.none());
    }),
  );
});
