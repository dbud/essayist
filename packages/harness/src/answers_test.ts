import { join } from "node:path";

import { expect, layer } from "@effect/vitest";
import { ModelProvider, ModelProviderError, type ModelReply } from "@essayist/core";
import { Effect, FileSystem, Layer } from "effect";
import { test } from "vitest";

import { answerId, layerStoredAnswers } from "./answers.ts";
import { layerTestFolder, TestRoot } from "./testing.ts";

const REPLY: ModelReply = {
  model: "claude-opus-5-5",
  text: '{"a": "---\\n"}\n---\n- item: [x]\n\n',
  usage: { inputTokens: 600, outputTokens: 11, cachedTokens: 0, reasoningTokens: 4 },
};

const JSON_REPLY: ModelReply = {
  model: "claude-opus-5-5",
  text: '{"text": "First line.\\n\\nSecond line."}',
};

const PROMPT = `  indented\n\n${"long ".repeat(60)}\ntrailing  \n\ttab: "quoted" # not a comment\n\n`;

const ask = (model = "opus", system = "") =>
  ModelProvider.use((provider) => provider.complete({ models: [model], system, prompt: PROMPT }));

/** Puts stored answers in front of a provider that gives these replies, in order. */
const withReplies = (replies: Effect.Effect<ModelReply, ModelProviderError>[]) => {
  const complete = () => Effect.suspend(() => replies.shift() ?? Effect.die("unexpected call"));
  return Effect.provide(
    Layer.provide(layerStoredAnswers, Layer.succeed(ModelProvider, { complete })),
  );
};

const answerPath = Effect.map(TestRoot, (root) =>
  join(root, "answers", `${answerId({ models: ["opus"], system: "", prompt: PROMPT })}.yaml`),
);

layer(layerTestFolder, { buildPerTest: true })((it) => {
  it.effect(
    "a repeated prompt gets the stored reply, and a reply that is not JSON exactly as it was",
    () =>
      Effect.gen(function* () {
        expect(yield* ask()).toEqual(REPLY);
        expect(yield* ask()).toEqual(REPLY);
      }).pipe(withReplies([Effect.succeed(REPLY)])),
  );

  it.effect("another model is asked again", () =>
    Effect.gen(function* () {
      yield* ask();
      expect((yield* ask("sonnet")).model).toBe("claude-sonnet-5-5");
    }).pipe(
      withReplies([
        Effect.succeed(REPLY),
        Effect.succeed({ ...REPLY, model: "claude-sonnet-5-5" }),
      ]),
    ),
  );

  it.effect("another effort is asked again, and only a set effort is stored", () =>
    Effect.gen(function* () {
      yield* ask();
      const low = ModelProvider.use((provider) =>
        provider.complete({ models: ["opus"], effort: "low", system: "", prompt: PROMPT }),
      );
      expect((yield* low).text).toBe("low");
      expect((yield* low).text).toBe("low");
      const fs = yield* FileSystem.FileSystem;
      const id = answerId({ models: ["opus"], effort: "low", system: "", prompt: PROMPT });
      const stored = yield* fs.readFileString(join(yield* TestRoot, "answers", `${id}.yaml`));
      expect(stored).toContain("effort: low");
      expect(yield* fs.readFileString(yield* answerPath)).not.toContain("effort");
    }).pipe(withReplies([Effect.succeed(REPLY), Effect.succeed({ ...REPLY, text: "low" })])),
  );

  it.effect("another system prompt is asked again", () =>
    Effect.gen(function* () {
      yield* ask();
      expect((yield* ask("opus", "You are an editor.")).text).toBe("again");
    }).pipe(withReplies([Effect.succeed(REPLY), Effect.succeed({ ...REPLY, text: "again" })])),
  );

  it.effect("a failed call is not stored", () =>
    Effect.gen(function* () {
      expect((yield* Effect.flip(ask())).message).toBe("limit reached");
      expect(yield* ask()).toEqual(REPLY);
    }).pipe(
      withReplies([
        Effect.fail(new ModelProviderError({ cause: "limit reached", retryable: false })),
        Effect.succeed(REPLY),
      ]),
    ),
  );

  it.effect("a prompt is stored as readable text", () =>
    Effect.gen(function* () {
      yield* ask();
      const fs = yield* FileSystem.FileSystem;
      expect(yield* fs.readFileString(yield* answerPath)).toContain(
        'tab: "quoted" # not a comment',
      );
    }).pipe(withReplies([Effect.succeed(REPLY)])),
  );

  it.effect("a JSON reply is stored as YAML and read back as compact JSON", () =>
    Effect.gen(function* () {
      expect((yield* ask()).text).toBe(JSON_REPLY.text);
      expect((yield* ask()).text).toBe('{"text":"First line.\\n\\nSecond line."}');
      const fs = yield* FileSystem.FileSystem;
      expect(yield* fs.readFileString(yield* answerPath)).toContain(
        "  json:\n    text: |-\n      First line.\n\n      Second line.\n",
      );
    }).pipe(withReplies([Effect.succeed(JSON_REPLY)])),
  );

  it.effect("a broken file fails the call and is named in the error", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(yield* answerPath, "model: opus");
      const error = yield* Effect.flip(ask());
      expect(error.retryable).toBe(false);
      expect(error.message).toContain(
        `invalid answers/${answerId({ models: ["opus"], system: "", prompt: PROMPT })}.yaml`,
      );
    }).pipe(withReplies([])),
  );
});

test("answerId -- a request without an effort keeps the id of answers stored before efforts", () => {
  expect(answerId({ models: ["opus"], system: "", prompt: "Hi" })).toBe("340df98758dc");
});
