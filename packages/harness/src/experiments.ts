import { ensureUser, ensureWorkspace, WorkspaceId, Workspaces } from "@essayist/core";
import { Effect } from "effect";

const owner = Effect.map(ensureUser({ email: "harness@localhost" }), ({ user }) => user);

/** The workspaces of the experiments. */
export const listExperiments = Effect.gen(function* () {
  const { id } = yield* owner;
  const listed = yield* Workspaces.use((workspaces) => workspaces.listWorkspacesForUser(id));
  return listed.map(({ workspace }) => workspace);
});

/** Runs a program in the workspace of an experiment. Creates the workspace on first use. */
export const inExperiment =
  (name: string) =>
  <A, E, R>(
    program: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, Exclude<R, WorkspaceId> | Workspaces> =>
    Effect.gen(function* () {
      const { id } = yield* owner;
      const workspace = yield* ensureWorkspace(name, id);
      return yield* Effect.provideService(program, WorkspaceId, { wsId: workspace.id });
    });
