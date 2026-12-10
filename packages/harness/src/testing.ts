import { join } from "node:path";

import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Context, Effect, FileSystem, Layer } from "effect";

import { layerHarness } from "./services.ts";

const PASS = `
name: Summary
models: [stub]
result: summarize
steps:
  summarize:
    prompt: "Summarize. {{essay}}"
    output: summary
`;

const MARKS_PASS = `
name: Marks
models: [stub]
result: mark
labels:
  grammar: Grammar
steps:
  mark:
    prompt: ["Mark it.", "{{labels}}", "{{essay}}"]
    output: marks
    labels: [grammar]
`;

const FILES = {
  "passes/first.yaml": PASS,
  "passes/second.yaml": PASS,
  "passes/marks.yaml": MARKS_PASS,
  "essays/drafts.md": "Every draft begins as an excuse.",
};

/** Path of a temporary folder with `FILES`, removed after the test. */
export class TestRoot extends Context.Service<TestRoot, string>()(
  "@essayist/harness/testing/TestRoot",
) {
  static readonly layer = Layer.effect(
    TestRoot,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "harness-" });
      yield* fs.makeDirectory(join(root, "passes"));
      yield* fs.makeDirectory(join(root, "essays"));
      for (const [path, text] of Object.entries(FILES)) {
        yield* fs.writeFileString(join(root, path), text);
      }
      return root;
    }),
  );
}

/** The harness services, running on a new `TestRoot`. */
export const layerTest = Layer.unwrap(Effect.map(TestRoot, layerHarness)).pipe(
  Layer.provideMerge(TestRoot.layer),
  Layer.provideMerge(NodeFileSystem.layer),
);
