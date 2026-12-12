import type { D1Database } from "@cloudflare/workers-types";
import * as D1Client from "@effect/sql-d1/D1Client";
import { Layer } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

import { layerAuthD1 } from "#/auth/auth_d1.ts";
import type { AuthStore } from "#/auth/service.ts";
import { layerReviewConfigD1 } from "#/config/config_d1.ts";
import type { ReviewConfig } from "#/config/service.ts";
import { layerFilesD1 } from "#/files/files_d1.ts";
import type { Files } from "#/files/service.ts";
import { layerInvitesD1 } from "#/invites/invites_d1.ts";
import type { Invites } from "#/invites/service.ts";
import { layerMarksD1 } from "#/marks/marks_d1.ts";
import type { Marks } from "#/marks/service.ts";
import { layerReviewRunsD1 } from "#/reviews/runs_d1.ts";
import type { ReviewRuns } from "#/reviews/service.ts";
import type { TraceEvents } from "#/reviews/trace/service.ts";
import { layerTraceEventsD1 } from "#/reviews/trace/trace_d1.ts";
import type { UserState } from "#/user_state/service.ts";
import { layerUserStateD1 } from "#/user_state/user_state_d1.ts";
import type { Workspaces } from "#/workspace/service.ts";
import { layerWorkspacesD1 } from "#/workspace/workspaces_d1.ts";

export type CoreServices =
  | AuthStore
  | Files
  | Invites
  | Marks
  | ReviewConfig
  | ReviewRuns
  | TraceEvents
  | UserState
  | Workspaces;

/** Every core service over a single D1 database. */
export const layerCoreD1: Layer.Layer<CoreServices, never, D1Client.D1Client | SqlClient> =
  Layer.mergeAll(
    layerAuthD1,
    layerFilesD1,
    layerInvitesD1,
    layerMarksD1,
    layerReviewConfigD1,
    layerReviewRunsD1,
    layerTraceEventsD1,
    layerUserStateD1,
    layerWorkspacesD1,
  );

/** The client over `db`, as both `D1Client` and `SqlClient`. */
export function layerD1(db: D1Database): Layer.Layer<D1Client.D1Client | SqlClient> {
  return Layer.orDie(D1Client.layer({ db }));
}
