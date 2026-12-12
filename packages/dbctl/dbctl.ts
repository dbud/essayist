// Database management CLI for the Essayist web app.
//
// Usage: pnpm dbctl <command> [args...] [--remote]
//
// The commands work on the D1 state of the vite dev server. --remote instead reaches the deployed
// database with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN from .env.

import { runMain } from "@essayist/cli";
import { Command } from "effect/cli";

import { grantRole } from "./commands/grant-role.ts";
import { invite, listInvites, uninvite } from "./commands/invites.ts";
import { listUsers } from "./commands/list-users.ts";
import { exportPass, importPass } from "./commands/passes.ts";
import { reset } from "./commands/reset.ts";
import { runs } from "./commands/runs.ts";
import { seed } from "./commands/seed.ts";
import { sql } from "./commands/sql.ts";
import { trace } from "./commands/trace.ts";
import { wipeRuns } from "./commands/wipe-runs.ts";
import { layerStore } from "./db.ts";
import pkg from "./package.json" with { type: "json" };
import { root } from "./root.ts";

const dbctl = root.pipe(
  Command.withSubcommands([
    reset,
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
