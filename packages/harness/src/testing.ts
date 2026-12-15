import { join } from "node:path";

import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { ModelProvider } from "@essayist/core";
import { Context, Effect, FileSystem, Layer } from "effect";

import { layerFolder } from "./folder.ts";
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

const JUDGE_PASS = `
name: Judge
models: [stub]
result: judge
steps:
  judge:
    prompt: ["Judge the reviews.", "{{attachments}}", "{{reviews}}", "{{essay}}"]
    output: summary
`;

const MIXED_PASS = `
name: Mixed
models: [sonnet]
result: summarize
steps:
  read:
    prompt: "Read it. {{essay}}"
    output: summary
  summarize:
    models: [opus]
    prompt: "Summarize. {{read}}"
    output: summary
`;

const FILES = {
  "passes/first.yaml": PASS,
  "passes/second.yaml": PASS,
  "passes/marks.yaml": MARKS_PASS,
  "passes/judge.yaml": JUDGE_PASS,
  "passes/mixed.yaml": MIXED_PASS,
  "essays/drafts.md": "Every draft begins as an excuse.",
  "rubric.md": "Quote the essay.",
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

export const layerTestRoot = Layer.provideMerge(TestRoot.layer, NodeFileSystem.layer);

/** Refuses every call, so that no test can reach a model. */
const layerNoModel = Layer.succeed(ModelProvider, {
  complete: () => Effect.die(new Error("a test called a model")),
});

/** The harness services, running on a new `TestRoot`. Only the model `stub` can be asked. */
export const layerTest = Layer.unwrap(Effect.map(TestRoot, layerHarness)).pipe(
  Layer.provide(layerNoModel),
  Layer.provideMerge(layerTestRoot),
);

/** The `Folder` service alone, on a new `TestRoot`. */
export const layerTestFolder = Layer.unwrap(Effect.map(TestRoot, layerFolder)).pipe(
  Layer.provideMerge(layerTestRoot),
);
