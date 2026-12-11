import { runMain } from "@essayist/cli";
import { Layer } from "effect";
import { Command, Flag } from "effect/cli";

import pkg from "#package.json" with { type: "json" };

import { layerClaude } from "./claude.ts";
import { mcp } from "./commands/mcp.ts";
import { run } from "./commands/run.ts";
import { layerHarness } from "./services.ts";

const harness = Command.make("harness").pipe(
  Command.withDescription("Runs review passes on essays outside the app."),
  Command.withSharedFlags({
    folder: Flag.Directory("folder").pipe(
      Flag.withDescription("Folder with the passes and essays; the current one by default."),
      Flag.withDefault("."),
    ),
  }),
  Command.withSubcommands([run, mcp]),
  Command.provide(({ folder }) => Layer.provide(layerHarness(folder), layerClaude())),
);

Command.run(harness, { version: pkg.version }).pipe(runMain);
