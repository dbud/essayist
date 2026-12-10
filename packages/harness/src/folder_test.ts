import { join } from "node:path";

import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";

import { layerFolder } from "./folder.ts";
import { layerTest, TestRoot } from "./testing.ts";

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("layerFolder refuses a missing folder and does not create it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = join(yield* TestRoot, "missing");
      const error = yield* Effect.flip(Effect.scoped(Layer.build(layerFolder(root))));
      expect(error.message).toBe(`no folder ${root}`);
      expect(yield* fs.exists(root)).toBe(false);
    }),
  );
});
