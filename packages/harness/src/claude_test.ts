import { join } from "node:path";

import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { afterEach, expect, layer, vi } from "@effect/vitest";
import { ModelProvider } from "@essayist/core";
import { Context, Effect, Fiber, FileSystem, Layer, Path, Schedule } from "effect";

import { layerClaude } from "./claude.ts";

const reply = (fields: object) =>
  JSON.stringify({
    result: "Done.",
    is_error: false,
    api_error_status: null,
    modelUsage: { "claude-sonnet-5-5": {} },
    usage: {
      input_tokens: 2,
      cache_creation_input_tokens: 600,
      cache_read_input_tokens: 40,
      output_tokens: 11,
      output_tokens_details: { thinking_tokens: 4 },
    },
    ...fields,
  });

/** A folder for a shell script in place of `claude`, and for the files written by the script. */
class FakeClaude extends Context.Service<FakeClaude, string>()("FakeClaude") {
  static readonly layer = Layer.effect(
    FakeClaude,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      return yield* fs.makeTempDirectoryScoped({ prefix: "fake-claude-" });
    }),
  );
}

/** Writes the script. `call` is its shell code for `claude -p`, with the folder in `$dir`. */
const install = (call: string, authMethod = "claude.ai") =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = yield* FakeClaude;
    const script = [
      "#!/bin/sh",
      `dir='${dir}'`,
      `if [ "$1" = auth ]; then echo '{"authMethod":"${authMethod}"}'; exit; fi`,
      call,
    ];
    yield* fs.writeFileString(join(dir, "claude"), script.join("\n"), { mode: 0o755 });
  });

const print = (text: string) => `cat <<'END'\n${text}\nEND`;

const ask = (prompt = "Read it.", system = "") =>
  Effect.gen(function* () {
    const executable = join(yield* FakeClaude, "claude");
    return yield* ModelProvider.use((provider) =>
      provider.complete({ models: ["sonnet"], system, prompt }),
    ).pipe(Effect.provide(layerClaude({ executable })));
  });

const read = (name: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    return yield* fs.readFileString(join(yield* FakeClaude, name));
  });

const layerTest = FakeClaude.layer.pipe(
  Layer.provideMerge(NodeChildProcessSpawner.layer),
  Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, Path.layer)),
);

afterEach(() => vi.unstubAllEnvs());

// the real clock, since the script sleeps
layer(layerTest, { buildPerTest: true, excludeTestServices: true })((it) => {
  it.effect("the prompt goes in as it is, and the reply comes back with its usage", () =>
    Effect.gen(function* () {
      yield* install(`cat > "$dir/stdin"\n${print(reply({ result: '{"a": "x"}\n' }))}`);
      const prompt = 'Read it.\n\n  "Quotes", $HOME and `ticks` -- don\'t change.\n';

      expect(yield* ask(prompt)).toEqual({
        text: '{"a": "x"}\n',
        model: "claude-sonnet-5-5",
        usage: { inputTokens: 642, outputTokens: 11, cachedTokens: 40, reasoningTokens: 4 },
      });
      expect(yield* read("stdin")).toBe(prompt);
    }),
  );

  it.effect("a call sees no credentials and runs in an empty folder", () =>
    Effect.gen(function* () {
      vi.stubEnv("ANTHROPIC_API_KEY", "secret");
      vi.stubEnv("ANTHROPIC_PROFILE", "default");
      yield* install(
        `env > "$dir/env"; ls -A > "$dir/files"; ls -A "$ANTHROPIC_CONFIG_DIR" >> "$dir/files"\n` +
          print(reply({})),
      );
      yield* ask();

      const names = (yield* read("env")).split("\n").map((line) => line.split("=")[0]);
      expect(names).toEqual(
        expect.arrayContaining(["PATH", "HOME", "USER", "ANTHROPIC_CONFIG_DIR"]),
      );
      expect(names).not.toContain("ANTHROPIC_API_KEY");
      expect(names).not.toContain("ANTHROPIC_PROFILE");
      expect(yield* read("files")).toBe("");
    }),
  );

  it.effect(
    "a call has no tools, settings or MCP servers, and the system prompt of the request",
    () =>
      Effect.gen(function* () {
        yield* install(`printf '%s\\n' "$@" > "$dir/args"\n${print(reply({}))}`);
        yield* ask("Read it.", "You are an editor.");
        expect((yield* read("args")).trim().split("\n")).toEqual([
          "-p",
          "--output-format=json",
          "--no-session-persistence",
          "--strict-mcp-config",
          "--disable-slash-commands",
          "--tools=",
          "--setting-sources=",
          '--settings={"switchModelsOnFlag":false}',
          "--system-prompt=You are an editor.",
          "--model=sonnet",
        ]);
      }),
  );

  it.effect("a request with an effort passes it on", () =>
    Effect.gen(function* () {
      yield* install(`printf '%s\\n' "$@" > "$dir/args"\n${print(reply({}))}`);
      const executable = join(yield* FakeClaude, "claude");
      yield* ModelProvider.use((provider) =>
        provider.complete({ models: ["sonnet"], effort: "low", system: "", prompt: "Read it." }),
      ).pipe(Effect.provide(layerClaude({ executable })));
      expect((yield* read("args")).trim().split("\n").at(-1)).toBe("--effort=low");
    }),
  );

  it.effect("a login other than a Claude plan is refused before the call", () =>
    Effect.gen(function* () {
      yield* install(`touch "$dir/called"\n${print(reply({}))}`, "oauth_token");
      expect(yield* Effect.flip(ask())).toMatchObject({
        message: expect.stringContaining("not signed in with a Claude plan"),
        retryable: false,
      });
      expect((yield* Effect.flip(read("called")))._tag).toBe("PlatformError");
    }),
  );

  it.effect("only a server error can be retried", () =>
    Effect.gen(function* () {
      const failWith = (status: number) =>
        print(reply({ is_error: true, api_error_status: status, result: `status ${status}` }));

      yield* install(`${failWith(429)}\nexit 1`);
      expect(yield* Effect.flip(ask())).toMatchObject({ message: "status 429", retryable: false });
      yield* install(`${failWith(529)}\nexit 1`);
      expect(yield* Effect.flip(ask())).toMatchObject({ message: "status 529", retryable: true });
    }),
  );

  it.effect("output that is not a reply fails the call", () =>
    Effect.gen(function* () {
      yield* install("echo oops; exit 1");
      expect(yield* Effect.flip(ask())).toMatchObject({
        message: "unexpected output of claude: oops\n",
        retryable: false,
      });
    }),
  );

  it.effect("at most two calls run at once", () =>
    Effect.gen(function* () {
      yield* install(
        [
          'touch "$dir/running.$$"',
          "sleep 0.2",
          'ls "$dir" | grep -c running >> "$dir/counts"',
          "sleep 0.1",
          'rm "$dir/running.$$"',
          print(reply({})),
        ].join("\n"),
      );
      const executable = join(yield* FakeClaude, "claude");
      yield* ModelProvider.use((provider) =>
        Effect.all(
          Array.from({ length: 5 }, () =>
            provider.complete({ models: ["sonnet"], system: "", prompt: "Hi" }),
          ),
          { concurrency: "unbounded" },
        ),
      ).pipe(Effect.provide(layerClaude({ executable })));

      const counts = (yield* read("counts")).trim().split("\n").map(Number);
      expect(Math.max(...counts)).toBe(2);
    }),
  );

  it.effect("stopping a call stops its process", () =>
    Effect.gen(function* () {
      yield* install('echo $$ > "$dir/pid"\nexec sleep 30');
      const fiber = yield* Effect.forkChild(ask());
      const pid = yield* read("pid").pipe(
        Effect.map(Number),
        Effect.filterOrFail((value) => value > 0),
        Effect.retry(Schedule.spaced("20 millis")),
      );
      yield* Fiber.interrupt(fiber);
      expect(() => process.kill(pid, 0)).toThrow("ESRCH");
    }),
  );
});
