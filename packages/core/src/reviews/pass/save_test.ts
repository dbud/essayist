import { layer } from "@effect/vitest";
import { assertEquals, assertInstanceOf } from "@std/assert";
import { Effect } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { layerTestWorkspace } from "#/reviews/testing.ts";

import { PassInvalidError } from "./document.ts";
import { savePass } from "./save.ts";

const PASS = `# kept as written
name: Short review
models: [m/a]
result: summary
steps:
  summary:
    prompt: "Summarize {{essay}}"
    output: summary
`;

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("savePass -- saves the document as written, named by its name", () =>
    Effect.gen(function* () {
      yield* savePass("short", PASS);

      const stored = yield* ReviewConfig.use((config) => config.getReviewPass("short"));
      assertEquals([stored.name, stored.document], ["Short review", PASS]);
    }),
  );

  it.effect("savePass -- refuses a pass that does not check, saving nothing", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(savePass("short", PASS.replace("{{essay}}", "{{nowhere}}")));

      assertInstanceOf(error, PassInvalidError);
      const passes = yield* ReviewConfig.use((config) => config.listReviewPasses());
      assertEquals(
        passes.map(({ id }) => id),
        [],
      );
    }),
  );
});
