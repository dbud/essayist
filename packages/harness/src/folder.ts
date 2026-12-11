import { join, resolve } from "node:path";

import { CommandError } from "@essayist/cli";
import { type CheckedPass, type PassInvalidError, readPass } from "@essayist/core";
import { Context, Effect, FileSystem, Layer, Option, type PlatformError } from "effect";

export interface Interface {
  /** Reads and checks `passes/<name>.yaml`. */
  pass(name: string): Effect.Effect<CheckedPass, PassInvalidError | PlatformError.PlatformError>;
  /** Reads `essays/<name>.md`. */
  essay(name: string): Effect.Effect<string, PlatformError.PlatformError>;
  /** The text of `answers/<id>.yaml`, if it is stored. */
  answer(id: string): Effect.Effect<Option.Option<string>, PlatformError.PlatformError>;
  saveAnswer(id: string, text: string): Effect.Effect<void, PlatformError.PlatformError>;
  /** Path of the SQLite database. */
  readonly database: string;
}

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

      return Folder.of({
        pass: (name) =>
          fs
            .readFileString(join(passes, `${name}.yaml`))
            .pipe(Effect.flatMap((document) => Effect.fromResult(readPass(document)))),
        essay: (name) => fs.readFileString(join(root, "essays", `${name}.md`)),
        answer: (id) =>
          fs.readFileString(answerPath(id)).pipe(
            Effect.map(Option.some),
            Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
          ),
        saveAnswer: (id, text) => fs.writeFileString(answerPath(id), text),
        database: join(state, "harness.sqlite"),
      });
    }),
  );
}
