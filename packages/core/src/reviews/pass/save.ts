import { Effect } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { ReviewPass } from "#/config/types.ts";

import { readPass } from "./check.ts";
import type { PassInvalidError } from "./document.ts";

/** Checks `document` and saves it as the pass `id`, named by its `name`. */
export function savePass(
  id: string,
  document: string,
): Effect.Effect<ReviewPass, PassInvalidError, ReviewConfig> {
  return Effect.gen(function* () {
    const checked = yield* Effect.fromResult(readPass(document));
    const pass = new ReviewPass({ id, name: checked.document.name, document });
    yield* ReviewConfig.use((config) => config.saveReviewPass(pass));
    return pass;
  });
}
