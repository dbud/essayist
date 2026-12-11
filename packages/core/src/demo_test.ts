import { layer } from "@effect/vitest";
import { assertEquals, assertInstanceOf } from "@std/assert";
import { Effect } from "effect";

import { seedDefaultConfig } from "./config/defaults.ts";
import { ReviewConfig } from "./config/service.ts";
import { seedDemoFiles } from "./demo.ts";
import { FileExistsError } from "./files/types.ts";
import { Marks } from "./marks/service.ts";
import { ReviewRuns } from "./reviews/service.ts";
import { layerTestWorkspace } from "./reviews/testing.ts";

const labelsOf = Effect.gen(function* () {
  const [run] = yield* ReviewRuns.use((runs) => runs.listRuns());
  assertEquals(run.status, "completed");
  const placed = yield* Marks.use((marks) => marks.ofRun(run.id));
  return placed.map((mark) => mark.label);
});

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect(
    "seedDemoFiles -- labels every demo mark, all but one with a category of the default config",
    () =>
      Effect.gen(function* () {
        // the default config seeds only an empty store, so the category of the harness goes first
        yield* ReviewConfig.use((config) => config.deleteCategory("grammar"));
        assertEquals(yield* seedDefaultConfig, true);
        yield* seedDemoFiles();

        const labels = yield* labelsOf;
        assertEquals(labels, ["thesis", "structure", "evidence", "style", "tone", "grammar"]);
        const categories = yield* ReviewConfig.use((config) => config.listCategories());
        const styled = new Set(categories.map((category) => category.label));
        assertEquals(
          labels.filter((label) => !styled.has(label)),
          ["style"],
        );
      }),
  );

  it.effect("seedDemoFiles -- seeding again is refused and changes nothing", () =>
    Effect.gen(function* () {
      yield* seedDemoFiles();
      assertInstanceOf(yield* Effect.flip(seedDemoFiles()), FileExistsError);
      assertEquals((yield* ReviewRuns.use((runs) => runs.listRuns())).length, 1);
    }),
  );
});
