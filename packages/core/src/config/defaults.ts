/// <reference types="vite/client" />

/** The review config a fresh database starts with. */

import { Effect, Option } from "effect";

import defaultPass from "./default_pass.yaml?raw";
import { ReviewConfig } from "./service.ts";
import { Category, ReviewPass } from "./types.ts";

export const DEFAULT_REVIEW_PASS_ID = "essay-review";

const categories = [
  category("evidence", "Evidence and support", "oklch(72% 0.14 153)"),
  category("grammar", "Grammar, mechanics, usage", "oklch(72% 0.11 326)"),
  category("structure", "Organization and flow", "oklch(82% 0.16 75)"),
  category("thesis", "Thesis and argument clarity", "oklch(64% 0.15 251)"),
  category("tone", "Voice, tone, and register", "oklch(65% 0.4 300)"),
];

/**
 * Seed the default config into an empty store and make its pass active. The config is shared by
 * every workspace and edited by admins, so a store with any config in it is left as it is; false
 * then.
 */
export const seedDefaultConfig: Effect.Effect<boolean, never, ReviewConfig> = Effect.gen(
  function* () {
    const config = yield* ReviewConfig;
    const existing = yield* Effect.all([config.listCategories(), config.listReviewPasses()]);
    if (existing.some((items) => items.length > 0)) return false;
    yield* Effect.forEach(categories, (item) => config.saveCategory(item));
    yield* config.saveReviewPass(
      new ReviewPass({ id: DEFAULT_REVIEW_PASS_ID, name: "Essay review", document: defaultPass }),
    );
    yield* config.setActiveReviewPass(DEFAULT_REVIEW_PASS_ID);
    return true;
  },
);

function category(label: string, description: string, color: string): Category {
  return new Category({
    id: label,
    label,
    description: Option.some(description),
    severity: Option.none(),
    color: Option.some(color),
  });
}
