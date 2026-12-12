// Database management CLI for the Essayist web app.
//
// Usage: pnpm dbctl <command> [args...] [--remote]
//
// The commands work on the D1 state of the vite dev server. --remote instead reaches the deployed
// database with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN from .env.

import { runMain } from "@essayist/cli";
import { Command, Flag } from "effect/cli";

import { grantRole } from "./commands/grant-role.ts";
import { invite, listInvites, uninvite } from "./commands/invites.ts";
import { listUsers } from "./commands/list-users.ts";
import { exportPass, importPass } from "./commands/passes.ts";
import { runs } from "./commands/runs.ts";
import { seed } from "./commands/seed.ts";
import { sql } from "./commands/sql.ts";
import { trace } from "./commands/trace.ts";
import { wipeRuns } from "./commands/wipe-runs.ts";
import { layerStore } from "./db.ts";
import pkg from "./package.json" with { type: "json" };

const dbctl = Command.make("dbctl").pipe(
  Command.withDescription("Database management CLI for the Essayist web app."),
  Command.withSharedFlags({
    remote: Flag.Boolean("remote").pipe(
      Flag.withDescription(
        "Use the deployed database instead of the D1 state of the vite dev server.",
      ),
      Flag.withDefault(false),
    ),
  }),
  Command.withSubcommands([
    seed,
    sql,
    listUsers,
    grantRole,
    invite,
    uninvite,
    listInvites,
    runs,
    trace,
    wipeRuns,
    importPass,
    exportPass,
  ]),
  Command.provide(({ remote }) => layerStore(remote)),
);

Command.run(dbctl, { version: pkg.version }).pipe(runMain);
