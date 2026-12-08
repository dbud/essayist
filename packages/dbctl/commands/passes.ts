import { readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";

import { Command } from "@cliffy/command";
import { ReviewConfig, savePass } from "@essayist/core";
import { Console, Effect, Option } from "effect";

import { CommandError, type DbctlGlobals, runStore } from "#/db.ts";

const reasonOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const readFile = (file: string) =>
  Effect.try({
    try: () => readFileSync(file, "utf8"),
    catch: (cause) => new CommandError({ message: `cannot read ${file}: ${reasonOf(cause)}` }),
  });

const writeFile = (file: string, text: string) =>
  Effect.try({
    try: () => writeFileSync(file, text),
    catch: (cause) => new CommandError({ message: `cannot write ${file}: ${reasonOf(cause)}` }),
  });

export const importPass = new Command<DbctlGlobals>()
  .description("Check a review pass in a YAML file and save it, as written.")
  .arguments("<file:string>")
  .option("--id <id:string>", "Pass id; the file name without its extension by default.")
  .option("--activate", "Make it the active pass.")
  .action(({ id, activate, ...globals }, file: string) =>
    runStore(
      globals,
      Effect.gen(function* () {
        const pass = yield* savePass(id ?? basename(file, extname(file)), yield* readFile(file));
        if (activate !== true) return yield* Console.log(`saved pass "${pass.id}" (${pass.name})`);
        yield* ReviewConfig.use((config) => config.setActiveReviewPass(pass.id));
        yield* Console.log(`saved pass "${pass.id}" (${pass.name}), now active`);
      }),
    ),
  );

export const exportPass = new Command<DbctlGlobals>()
  .description("Print a review pass as written. The active pass by default.")
  .arguments("[id:string]")
  .option("--out <file:string>", "Write it to a file instead.")
  .action(({ out: file, ...globals }, id?: string) =>
    runStore(
      globals,
      Effect.gen(function* () {
        const config = yield* ReviewConfig;
        const active = id === undefined ? yield* config.getActiveReviewPassId() : Option.some(id);
        if (Option.isNone(active)) {
          return yield* new CommandError({ message: "no active pass; name one by its id" });
        }
        const pass = yield* config.getReviewPass(active.value);
        if (file === undefined) {
          yield* Effect.sync(() => process.stdout.write(pass.document));
        } else {
          yield* writeFile(file, pass.document);
          yield* Console.log(`wrote pass "${pass.id}" (${pass.name}) to ${file}`);
        }
      }),
    ),
  );
