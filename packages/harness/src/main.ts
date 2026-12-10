import { resolve } from "node:path";

import { Command } from "@cliffy/command";

import { mcp } from "./commands/mcp.ts";
import { run } from "./commands/run.ts";

// pnpm runs the script in the package folder and sets INIT_CWD to the original folder
const cwd = process.env.INIT_CWD ?? process.cwd();

await new Command()
  .name("harness")
  .description("Runs review passes on essays outside the app.")
  .option("--folder <path:string>", "Folder with the passes and essays.", {
    global: true,
    default: cwd,
    value: (path: string) => resolve(cwd, path),
  })
  .command("run", run)
  .command("mcp", mcp)
  .parse(process.argv.slice(2));
