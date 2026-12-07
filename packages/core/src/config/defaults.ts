/** The review config a fresh database starts with. */

import { Effect, Option } from "effect";

import { ReviewConfig } from "./service.ts";
import { Category, ReviewPass } from "./types.ts";

export const DEFAULT_REVIEW_PASS_ID = "essay-review";

const categories = [
  {
    id: "evidence",
    label: "evidence",
    description: "Evidence and support",
    color: "oklch(72% 0.14 153)",
  },
  {
    id: "grammar",
    label: "grammar",
    description: "Grammar, mechanics, usage",
    color: "oklch(72% 0.11 326)",
  },
  {
    id: "structure",
    label: "structure",
    description: "Organization and flow",
    color: "oklch(82% 0.16 75)",
  },
  {
    id: "thesis",
    label: "thesis",
    description: "Thesis and argument clarity",
    color: "oklch(64% 0.15 251)",
  },
  {
    id: "tone",
    label: "tone",
    description: "Voice, tone, and register",
    color: "oklch(65% 0.4 300)",
  },
] as const;

const pass = new ReviewPass({ id: DEFAULT_REVIEW_PASS_ID, name: "Essay review" });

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
    for (const { description, color, ...fields } of categories) {
      yield* config.saveCategory(
        new Category({
          ...fields,
          description: Option.some(description),
          severity: Option.none(),
          color: Option.some(color),
        }),
      );
    }
    yield* config.saveReviewPass(pass);
    yield* config.setActiveReviewPass(pass.id);
    return true;
  },
);
