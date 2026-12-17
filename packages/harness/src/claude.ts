import {
  type Effort,
  type ModelCallUsage,
  ModelProvider,
  ModelProviderError,
  type Prompt,
} from "@essayist/core";
import { Effect, FileSystem, Layer, type PlatformError, Schema, Semaphore, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const MAX_CALLS = 2;
const CALL_TIMEOUT = "10 minutes";

/** No tools, settings, MCP servers or saved sessions. The system prompt comes from the request. */
const CALL_ARGS = [
  "-p",
  "--output-format=json",
  "--no-session-persistence",
  "--strict-mcp-config",
  "--disable-slash-commands",
  "--tools=",
  "--setting-sources=",
  // refuse a flagged prompt instead of sending it to another model
  `--settings=${JSON.stringify({ switchModelsOnFlag: false })}`,
];

const LoginStatus = Schema.fromJsonString(Schema.Struct({ authMethod: Schema.String }));

const CallResult = Schema.fromJsonString(
  Schema.Struct({
    /** The reply, or the message of an error. */
    result: Schema.String,
    is_error: Schema.Boolean,
    api_error_status: Schema.optionalKey(Schema.NullOr(Schema.Int)),
    /** By model name. */
    modelUsage: Schema.Record(Schema.String, Schema.Unknown),
    usage: Schema.Struct({
      input_tokens: Schema.Int,
      cache_creation_input_tokens: Schema.Int,
      cache_read_input_tokens: Schema.Int,
      output_tokens: Schema.Int,
      output_tokens_details: Schema.optionalKey(Schema.Struct({ thinking_tokens: Schema.Int })),
    }),
  }),
);
type CallResult = typeof CallResult.Type;

export interface ClaudeOptions {
  readonly executable?: string;
}

/**
 * Calls models through Claude Code, within the limits of the Claude plan. Each call runs `claude
 * -p` in a new process, without access to API keys or the Anthropic Console profile of the user.
 * Only the first of `models` is asked.
 */
export function layerClaude({ executable = "claude" }: ClaudeOptions = {}): Layer.Layer<
  ModelProvider,
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  return Layer.effect(
    ModelProvider,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const fs = yield* FileSystem.FileSystem;
      const empty = yield* fs.makeTempDirectoryScoped({ prefix: "harness-claude-" });
      const semaphore = yield* Semaphore.make(MAX_CALLS);

      const claude = (args: readonly string[], stdin = "") =>
        spawner.string(
          ChildProcess.make(executable, args, {
            // Claude Code loads memory notes and instructions by folder
            cwd: empty,
            env: {
              PATH: process.env.PATH,
              HOME: process.env.HOME,
              USER: process.env.USER,
              ANTHROPIC_CONFIG_DIR: empty,
            },
            stdin: Stream.encodeText(Stream.make(stdin)),
            stderr: "inherit",
          }),
        );

      const checkLogin = Effect.gen(function* () {
        const output = yield* claude(["auth", "status"]);
        const { authMethod } = yield* decodeOutput(LoginStatus, output);
        if (authMethod !== "claude.ai") return yield* failure(NOT_SIGNED_IN);
      });

      const call = Effect.fn("claude")(function* (
        model: string,
        effort: Effort | undefined,
        { system, prompt }: Prompt,
      ) {
        yield* checkLogin;
        const args = [...CALL_ARGS, `--system-prompt=${system}`, `--model=${model}`];
        if (effort !== undefined) args.push(`--effort=${effort}`);
        const output = yield* claude(args, prompt);
        const reply = yield* decodeOutput(CallResult, output);
        if (reply.is_error) {
          return yield* failure(reply.result, (reply.api_error_status ?? 0) >= 500);
        }
        const [answeredBy = model] = Object.keys(reply.modelUsage);
        return { text: reply.result, model: answeredBy, usage: usageOf(reply) };
      });

      return ModelProvider.of({
        complete: ({ models: [model], effort, ...prompt }) =>
          call(model, effort, prompt).pipe(
            Effect.timeout(CALL_TIMEOUT),
            Effect.catchTags({
              PlatformError: (cause) => failure(cause),
              TimeoutError: (cause) => failure(cause, true),
            }),
            semaphore.withPermit,
          ),
      });
    }),
  );
}

const NOT_SIGNED_IN = "Claude Code is not signed in with a Claude plan; run `claude` and `/login`";

const failure = (cause: unknown, retryable = false) =>
  Effect.fail(new ModelProviderError({ cause, retryable }));

const decodeOutput = <T>(schema: Schema.Codec<T, string>, output: string) =>
  Effect.catchTag(Schema.decodeEffect(schema)(output), "SchemaError", () =>
    failure(`unexpected output of claude: ${output.slice(0, 200)}`),
  );

function usageOf({ usage }: CallResult): ModelCallUsage {
  return {
    inputTokens:
      usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens,
    outputTokens: usage.output_tokens,
    cachedTokens: usage.cache_read_input_tokens,
    reasoningTokens: usage.output_tokens_details?.thinking_tokens ?? 0,
  };
}
