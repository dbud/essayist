import { ensureUser, ensureWorkspace, WorkspaceId, type Workspaces } from "@essayist/core";
import { Effect } from "effect";

const OWNER_EMAIL = "harness@localhost";

/** Runs a program in the workspace of an experiment. Creates the workspace on first use. */
export const inExperiment =
  (name: string) =>
  <A, E, R>(
    program: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, Exclude<R, WorkspaceId> | Workspaces> =>
    Effect.gen(function* () {
      const { user } = yield* ensureUser({ email: OWNER_EMAIL });
      const { id } = yield* ensureWorkspace(name, user.id);
      return yield* Effect.provideService(program, WorkspaceId, { wsId: id });
    });
