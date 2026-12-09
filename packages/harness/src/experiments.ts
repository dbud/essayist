import { WorkspaceId, Workspaces } from "@essayist/core";
import { Effect, Option } from "effect";

const OWNER_EMAIL = "harness@localhost";

const findOrCreateOwner = Effect.gen(function* () {
  const workspaces = yield* Workspaces;
  const existing = yield* workspaces.getUserByEmail(OWNER_EMAIL);
  if (Option.isSome(existing)) return existing.value;
  return yield* Effect.orDie(workspaces.createUser({ email: OWNER_EMAIL }));
});

/** Runs `program` in the workspace of an experiment. Creates the workspace on first use. */
export function inExperiment<A, E, R>(
  name: string,
  program: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, WorkspaceId> | Workspaces> {
  return Effect.gen(function* () {
    const wsId = yield* findOrCreateWorkspace(name);
    return yield* Effect.provideService(program, WorkspaceId, { wsId });
  });
}

function findOrCreateWorkspace(name: string): Effect.Effect<string, never, Workspaces> {
  return Effect.gen(function* () {
    const workspaces = yield* Workspaces;
    const owner = yield* findOrCreateOwner;
    const listed = yield* workspaces.listWorkspacesForUser(owner.id);
    const existing = listed.find(({ workspace }) => workspace.name === name);
    if (existing !== undefined) return existing.workspace.id;
    const created = yield* workspaces.createWorkspace(name, owner.id);
    return created.id;
  });
}
