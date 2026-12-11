import { Effect } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { ReviewPass } from "#/config/types.ts";

import { readPass } from "./check.ts";

/** Checks `document` and saves it as the pass `id`, named by its `name`. */
export const savePass = Effect.fn("savePass")(function* (id: string, document: string) {
  const checked = yield* Effect.fromResult(readPass(document));
  const pass = new ReviewPass({ id, name: checked.document.name, document });
  yield* ReviewConfig.use((config) => config.saveReviewPass(pass));
  return pass;
});
