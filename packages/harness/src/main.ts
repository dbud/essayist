import { statSync } from "node:fs";
import { resolve } from "node:path";

import { Command, ValidationError } from "@cliffy/command";

import { run } from "./commands/run.ts";

// pnpm runs the script in the package folder and sets INIT_CWD to the original folder
const cwd = process.env.INIT_CWD ?? process.cwd();

await new Command()
  .name("harness")
  .description("Runs review passes on essays outside the app.")
  .option("--folder <path:string>", "Folder with the passes and essays.", {
    global: true,
    default: cwd,
    value: (path: string) => {
      const folder = resolve(cwd, path);
      if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory())
        throw new ValidationError(`no folder ${folder}`);
      return folder;
    },
  })
  .command("run", run)
  .parse(process.argv.slice(2));
