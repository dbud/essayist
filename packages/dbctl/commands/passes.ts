import { basename, extname } from "node:path";

import { CommandError } from "@essayist/cli";
import { ReviewConfig, savePass } from "@essayist/core";
import { Console, Effect, FileSystem, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";

export const importPass = Command.make(
  "import-pass",
  {
    file: Argument.String("file"),
    id: Flag.String("id").pipe(
      Flag.withDescription("Pass id; the file name without its extension by default."),
      Flag.optional,
    ),
    activate: Flag.Boolean("activate").pipe(
      Flag.withDescription("Make it the active pass."),
      Flag.withDefault(false),
    ),
  },
  Effect.fn("import-pass")(function* ({ file, id, activate }) {
    const document = yield* FileSystem.FileSystem.use((fs) => fs.readFileString(file));
    const pass = yield* savePass(
      Option.getOrElse(id, () => basename(file, extname(file))),
      document,
    );
    if (!activate) return yield* Console.log(`saved pass "${pass.id}" (${pass.name})`);
    yield* ReviewConfig.use((config) => config.setActiveReviewPass(pass.id));
    yield* Console.log(`saved pass "${pass.id}" (${pass.name}), now active`);
  }),
).pipe(Command.withDescription("Check a review pass in a YAML file and save it, as written."));

export const exportPass = Command.make(
  "export-pass",
  {
    id: Argument.String("id").pipe(Argument.optional),
    out: Flag.String("out").pipe(
      Flag.withDescription("Write it to a file instead."),
      Flag.optional,
    ),
  },
  Effect.fn("export-pass")(function* ({ id, out }) {
    const config = yield* ReviewConfig;
    const passId = Option.isSome(id) ? id : yield* config.findActiveReviewPassId();
    if (Option.isNone(passId)) {
      return yield* new CommandError({ message: "no active pass; name one by its id" });
    }
    const pass = yield* config.getReviewPass(passId.value);
    if (Option.isNone(out)) {
      return yield* Effect.sync(() => void process.stdout.write(pass.document));
    }
    yield* FileSystem.FileSystem.use((fs) => fs.writeFileString(out.value, pass.document));
    yield* Console.log(`wrote pass "${pass.id}" (${pass.name}) to ${out.value}`);
  }),
).pipe(Command.withDescription("Print a review pass as written. The active pass by default."));
