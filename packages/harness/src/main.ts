// Usage: pnpm harness <lab folder>

import { resolve } from "node:path";

import { migrations } from "@essayist/core/migrations";

const [folder] = process.argv.slice(2);
if (folder === undefined) {
  console.error("usage: pnpm harness <lab folder>");
  process.exitCode = 1;
} else {
  // pnpm runs the script in the package folder; INIT_CWD is the folder pnpm was started in
  const root = resolve(process.env.INIT_CWD ?? process.cwd(), folder);
  console.log(`lab folder ${root}, core with ${migrations.length} migrations`);
}
