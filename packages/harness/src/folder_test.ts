import { join } from "node:path";

import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";

import { layerFolder } from "./folder.ts";
import { layerTestRoot, TestRoot } from "./testing.ts";

const openFolder = (root: string) => Effect.scoped(Layer.build(layerFolder(root)));

layer(layerTestRoot, { buildPerTest: true })((it) => {
  it.effect("layerFolder refuses a missing folder and does not create it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = join(yield* TestRoot, "missing");
      const error = yield* Effect.flip(openFolder(root));
      expect(error.message).toBe(`no passes folder in ${root}`);
      expect(yield* fs.exists(root)).toBe(false);
    }),
  );

  it.effect("layerFolder refuses a folder without passes and writes nothing to it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = join(yield* TestRoot, "essays");
      const before = yield* fs.readDirectory(root);
      yield* Effect.flip(openFolder(root));
      expect(yield* fs.readDirectory(root)).toEqual(before);
    }),
  );
});
