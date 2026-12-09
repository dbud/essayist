// Usage: pnpm harness <folder>

import { resolve } from "node:path";

import { ReviewConfig } from "@essayist/core";
import { Console, Effect } from "effect";

import { layerHarness } from "./services.ts";

const [folder] = process.argv.slice(2);
if (folder === undefined) {
  console.error("usage: pnpm harness <folder>");
  process.exitCode = 1;
} else {
  // pnpm runs the script in the package folder and sets INIT_CWD to the original folder
  const root = resolve(process.env.INIT_CWD ?? process.cwd(), folder);
  await ReviewConfig.use((config) => config.listCategories()).pipe(
    Effect.flatMap((categories) =>
      Console.log(`folder ${root}, with ${categories.length} categories`),
    ),
    Effect.provide(layerHarness(root)),
    Effect.runPromise,
  );
}
