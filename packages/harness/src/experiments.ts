import { CommandError } from "@essayist/cli";
import { ensureUser, ensureWorkspace, WorkspaceId, Workspaces } from "@essayist/core";
import { Effect } from "effect";

const owner = Effect.map(ensureUser({ email: "harness@localhost" }), ({ user }) => user);

/** The workspaces of the experiments. */
export const listExperiments = Effect.gen(function* () {
  const { id } = yield* owner;
  const listed = yield* Workspaces.use((workspaces) => workspaces.listWorkspacesForUser(id));
  return listed.map(({ workspace }) => workspace);
});

/** The workspace of an existing experiment. */
export const getExperiment = Effect.fn("getExperiment")(function* (name: string) {
  const experiments = yield* listExperiments;
  const found = experiments.find((experiment) => experiment.name === name);
  if (found !== undefined) return found;
  const known = experiments.map((experiment) => experiment.name).join(", ") || "none";
  return yield* new CommandError({ message: `no experiment "${name}", known: ${known}` });
});

/** Runs a program in the workspace of an existing experiment. */
export const inExistingExperiment =
  (name: string) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    Effect.flatMap(getExperiment(name), ({ id }) =>
      Effect.provideService(program, WorkspaceId, { wsId: id }),
    );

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
