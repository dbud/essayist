import { join, resolve } from "node:path";

import { CommandError } from "@essayist/cli";
import {
  asMessage,
  Brief,
  type CheckedPass,
  type PassInvalidError,
  readPass,
} from "@essayist/core";
import { Context, Effect, FileSystem, Layer, Option, type PlatformError, Schema } from "effect";
import { parse } from "yaml";

/** The text of an essay and the brief of its writer. */
export interface Essay {
  readonly content: string;
  readonly brief: Brief;
}

export interface Interface {
  /** Reads and checks `passes/<name>.yaml`. */
  readPass(
    name: string,
  ): Effect.Effect<CheckedPass, PassInvalidError | PlatformError.PlatformError>;
  /**
   * Reads `essays/<name>.md` and the brief in `essays/<name>.yaml`. The brief is empty when the
   * YAML file is missing or has none.
   */
  readEssay(name: string): Effect.Effect<Essay, CommandError | PlatformError.PlatformError>;
  /** Reads a file at a path relative to the folder. */
  readFile(path: string): Effect.Effect<string, PlatformError.PlatformError>;
  /** The text of `answers/<id>.yaml`, if it is stored. */
  findAnswer(id: string): Effect.Effect<Option.Option<string>, PlatformError.PlatformError>;
  writeAnswer(id: string, text: string): Effect.Effect<void, PlatformError.PlatformError>;
  /** Path of the SQLite database. */
  readonly database: string;
}

/** The part of `essays/<name>.yaml` the harness reads. The other fields are for judging reviews. */
const Sidecar = Schema.Struct({ brief: Schema.optionalKey(Brief) });

/** The folder of passes, essays, stored answers and harness state. */
export class Folder extends Context.Service<Folder, Interface>()("@essayist/harness/Folder") {}

export function layerFolder(
  root: string,
): Layer.Layer<Folder, CommandError | PlatformError.PlatformError, FileSystem.FileSystem> {
  return Layer.effect(
    Folder,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      // checked before the first write, so that a wrong folder stays as it is
      const passes = join(root, "passes");
      if (!(yield* fs.exists(passes))) {
        return yield* new CommandError({ message: `no passes folder in ${resolve(root)}` });
      }

      const state = join(root, "state");
      yield* fs.makeDirectory(state, { recursive: true });
      const answers = join(root, "answers");
      yield* fs.makeDirectory(answers, { recursive: true });
      const answerPath = (id: string) => join(answers, `${id}.yaml`);
      const readIfExists = (path: string) =>
        fs.readFileString(path).pipe(
          Effect.map(Option.some),
          Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
        );

      return Folder.of({
        readPass: (name) =>
          fs
            .readFileString(join(passes, `${name}.yaml`))
            .pipe(Effect.flatMap((document) => Effect.fromResult(readPass(document)))),
        readEssay: Effect.fn("Folder.readEssay")(function* (name) {
          const content = yield* fs.readFileString(join(root, "essays", `${name}.md`));
          const sidecar = yield* readIfExists(join(root, "essays", `${name}.yaml`));
          if (Option.isNone(sidecar)) return { content, brief: {} };
          const { brief = {} } = yield* Effect.try({
            // an empty file parses as null
            try: () => Schema.decodeUnknownSync(Sidecar)(parse(sidecar.value) ?? {}),
            catch: (cause) =>
              new CommandError({ message: `invalid essays/${name}.yaml: ${asMessage(cause)}` }),
          });
          return { content, brief };
        }),
        readFile: (path) => fs.readFileString(join(root, path)),
        findAnswer: (id) => readIfExists(answerPath(id)),
        writeAnswer: (id, text) => fs.writeFileString(answerPath(id), text),
        database: join(state, "harness.sqlite"),
      });
    }),
  );
}
