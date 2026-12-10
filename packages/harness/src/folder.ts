import { join } from "node:path";

import { CommandError } from "@essayist/cli";
import { type CheckedPass, type PassInvalidError, readPass } from "@essayist/core";
import { Context, Effect, FileSystem, Layer, type PlatformError } from "effect";

export interface Interface {
  /** Reads and checks `passes/<name>.yaml`. */
  pass(name: string): Effect.Effect<CheckedPass, PassInvalidError | PlatformError.PlatformError>;
  /** Reads `essays/<name>.md`. */
  essay(name: string): Effect.Effect<string, PlatformError.PlatformError>;
  /** Path of the SQLite database. */
  readonly database: string;
}

/** The folder with the passes, the essays and the state of the harness. */
export class Folder extends Context.Service<Folder, Interface>()("@essayist/harness/Folder") {}

export function layerFolder(
  root: string,
): Layer.Layer<Folder, CommandError | PlatformError.PlatformError, FileSystem.FileSystem> {
  return Layer.effect(
    Folder,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const exists = yield* fs.exists(root);
      if (!exists) return yield* new CommandError({ message: `no folder ${root}` });

      const state = join(root, "state");
      yield* fs.makeDirectory(state, { recursive: true });

      return Folder.of({
        pass: (name) =>
          fs
            .readFileString(join(root, "passes", `${name}.yaml`))
            .pipe(Effect.flatMap((document) => Effect.fromResult(readPass(document)))),
        essay: (name) => fs.readFileString(join(root, "essays", `${name}.md`)),
        database: join(state, "harness.sqlite"),
      });
    }),
  );
}
