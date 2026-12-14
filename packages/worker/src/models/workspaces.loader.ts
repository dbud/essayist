import { UserState, Workspaces } from "@essayist/core";
import { Effect, Option } from "effect";

import type { WorkspacesData } from "./workspaces.data.ts";

/**
 * The workspaces of a user. `choose` picks the selected workspace from their ids; without a pick,
 * it is the workspace opened last, else the first.
 */
export function workspacesLoader(
  userId: string,
  choose?: (ids: readonly string[]) => string | null,
): Effect.Effect<typeof WorkspacesData.Type, never, Workspaces | UserState> {
  return Effect.gen(function* () {
    const workspaces = yield* Workspaces.use((store) => store.listWorkspacesForUser(userId));
    const ids = workspaces.map(({ workspace }) => workspace.id);
    const persisted = yield* UserState.use((store) => store.findSelectedWorkspace(userId));
    const selectedId =
      choose?.(ids) ?? ids.find((id) => Option.contains(persisted, id)) ?? ids[0] ?? null;
    return { workspaces, selectedId };
  });
}
