import { layer } from "@effect/vitest";
import { assertEquals } from "@std/assert";
import { Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";

import { testLayerD1 } from "#/d1/testing.ts";
import { layerFilesD1 } from "#/files/files_d1.ts";
import { Files } from "#/files/service.ts";
import { Workspaces } from "#/workspace/service.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";
import { layerWorkspacesD1 } from "#/workspace/workspaces_d1.ts";

import { UserState } from "./service.ts";
import { layerUserStateD1 } from "./user_state_d1.ts";

const layerTest = testLayerD1(Layer.mergeAll(layerUserStateD1, layerWorkspacesD1, layerFilesD1));

/** A user who owns a workspace for each of the names. */
const userWith = (email: string, ...names: string[]) =>
  Effect.gen(function* () {
    const workspaces = yield* Workspaces;
    const user = yield* Effect.orDie(workspaces.createUser({ email }));
    const ids: string[] = [];
    for (const name of names) ids.push((yield* workspaces.createWorkspace(name, user.id)).id);
    return { userId: user.id, ids };
  });

/** Open a workspace a second after the last open, so each open is later than the one before. */
const open = (userId: string, wsId: string) =>
  Effect.andThen(
    TestClock.adjust(Duration.seconds(1)),
    UserState.use((state) => state.setSelectedWorkspace(userId, wsId)),
  );

/** The id of a new file. */
const createFile = (wsId: string, path: string) =>
  Files.use((files) => files.createAt(path, "text")).pipe(
    Effect.map(({ file }) => file.id),
    Effect.provideService(WorkspaceId, { wsId }),
    Effect.orDie,
  );

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("UserState -- the selected workspace is the one opened last", () =>
    Effect.gen(function* () {
      const state = yield* UserState;
      const { userId, ids } = yield* userWith("a@example.com", "One", "Two");
      assertEquals(yield* state.findSelectedWorkspace(userId), Option.none());
      yield* open(userId, ids[0]);
      yield* open(userId, ids[1]);
      assertEquals(yield* state.findSelectedWorkspace(userId), Option.some(ids[1]));
      yield* open(userId, ids[0]);
      assertEquals(yield* state.findSelectedWorkspace(userId), Option.some(ids[0]));
    }),
  );

  it.effect("UserState -- leaving the selected workspace selects the one opened before", () =>
    Effect.gen(function* () {
      const workspaces = yield* Workspaces;
      const { userId: owner, ids } = yield* userWith("owner@example.com", "Shared");
      const { userId, ids: own } = yield* userWith("member@example.com", "Own");
      yield* Effect.orDie(workspaces.addMember(ids[0], userId, "editor"));
      yield* open(userId, own[0]);
      yield* open(userId, ids[0]);

      yield* Effect.orDie(workspaces.removeMember(ids[0], userId));
      const state = yield* UserState;
      assertEquals(yield* state.findSelectedWorkspace(userId), Option.some(own[0]));
      assertEquals(yield* state.findSelectedWorkspace(owner), Option.none());
    }),
  );

  it.effect("UserState -- a deleted workspace is never the selected one", () =>
    Effect.gen(function* () {
      const { userId, ids } = yield* userWith("a@example.com", "Kept", "Gone");
      yield* open(userId, ids[0]);
      yield* open(userId, ids[1]);
      yield* Workspaces.use((workspaces) => workspaces.deleteWorkspace(ids[1], userId));
      assertEquals(
        yield* UserState.use((state) => state.findSelectedWorkspace(userId)),
        Option.some(ids[0]),
      );
    }),
  );

  it.effect("UserState -- the selected file is kept per workspace", () =>
    Effect.gen(function* () {
      const state = yield* UserState;
      const { userId, ids } = yield* userWith("a@example.com", "One", "Two");
      const a = yield* createFile(ids[0], "a.md");
      const c = yield* createFile(ids[0], "c.md");
      const b = yield* createFile(ids[1], "b.md");
      assertEquals(yield* state.findSelectedFile(userId, ids[0]), Option.none());

      yield* state.setSelectedFile(userId, ids[0], a);
      yield* state.setSelectedFile(userId, ids[1], b);
      assertEquals(yield* state.findSelectedFile(userId, ids[0]), Option.some(a));
      assertEquals(yield* state.findSelectedFile(userId, ids[1]), Option.some(b));
      yield* state.setSelectedFile(userId, ids[0], c);
      assertEquals(yield* state.findSelectedFile(userId, ids[0]), Option.some(c));
    }),
  );

  it.effect("UserState -- an id with no file in the workspace selects nothing", () =>
    Effect.gen(function* () {
      const state = yield* UserState;
      const { userId, ids } = yield* userWith("a@example.com", "One", "Two");
      const a = yield* createFile(ids[0], "a.md");
      const other = yield* createFile(ids[1], "b.md");
      yield* state.setSelectedFile(userId, ids[0], a);
      yield* state.setSelectedFile(userId, ids[0], "missing");
      yield* state.setSelectedFile(userId, ids[0], other);
      assertEquals(yield* state.findSelectedFile(userId, ids[0]), Option.some(a));
    }),
  );

  it.effect("UserState -- users are isolated", () =>
    Effect.gen(function* () {
      const state = yield* UserState;
      const workspaces = yield* Workspaces;
      const { userId: first, ids } = yield* userWith("a@example.com", "Shared");
      const { userId: second } = yield* userWith("b@example.com");
      yield* Effect.orDie(workspaces.addMember(ids[0], second, "editor"));
      const a = yield* createFile(ids[0], "a.md");
      yield* open(first, ids[0]);
      yield* state.setSelectedFile(first, ids[0], a);
      assertEquals(yield* state.findSelectedWorkspace(second), Option.none());
      assertEquals(yield* state.findSelectedFile(second, ids[0]), Option.none());
    }),
  );
});
