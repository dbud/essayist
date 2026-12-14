import { layer } from "@effect/vitest";
import { assertEquals, assertInstanceOf } from "@std/assert";
import { Effect, Option, Result } from "effect";

import { testLayerD1 } from "#/d1/testing.ts";

import { Workspaces } from "./service.ts";
import {
  LastOwnerError,
  UserEmailTakenError,
  UserMissingError,
  type WorkspaceMember,
} from "./types.ts";
import { layerWorkspacesD1 } from "./workspaces_d1.ts";

/** The role of a user in a workspace, or undefined when they are not a member. */
const roleOf = (wsId: string, userId: string) =>
  Workspaces.use((store) => store.listMembers(wsId)).pipe(
    Effect.map((members) => members.find((member) => member.userId === userId)?.role),
  );

layer(testLayerD1(layerWorkspacesD1), { buildPerTest: true })((it) => {
  it.effect("Workspaces -- create + get user", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const user = yield* store.createUser({
        email: "alice@example.com",
        name: "Alice",
        picture: "https://example.com/a.png",
      });
      assertEquals(user.email, "alice@example.com");
      assertEquals(user.name, Option.some("Alice"));
      assertEquals(user.picture, Option.some("https://example.com/a.png"));
      assertEquals(user.role, "writer");

      assertEquals(Option.getOrThrow(yield* store.findUser(user.id)).email, "alice@example.com");
      assertEquals(
        Option.getOrThrow(yield* store.findUserByEmail("alice@example.com")).id,
        user.id,
      );
    }),
  );

  it.effect("Workspaces -- updateUser replaces profile fields", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const created = yield* store.createUser({ email: "alice@example.com" });
      const updated = yield* store.updateUser(created.id, {
        name: "Alice",
        picture: "https://example.com/a.png",
      });
      assertEquals(updated.name, Option.some("Alice"));
      assertEquals(Option.getOrThrow(yield* store.findUser(created.id)).name, Option.some("Alice"));
    }),
  );

  it.effect("Workspaces -- updateUser clears a missing or empty field", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const created = yield* store.createUser({
        email: "alice@example.com",
        name: "Alice",
        picture: "https://example.com/a.png",
      });
      const updated = yield* store.updateUser(created.id, { name: "" });
      assertEquals(updated.name, Option.none());
      assertEquals(updated.picture, Option.none());
    }),
  );

  it.effect("Workspaces -- updating an unknown user fails as missing", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      assertInstanceOf(
        yield* Effect.flip(store.updateUser("nope", { name: "x" })),
        UserMissingError,
      );
      assertInstanceOf(yield* Effect.flip(store.setUserRole("nope", "admin")), UserMissingError);
    }),
  );

  it.effect("Workspaces -- setUserRole grants admin", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const created = yield* store.createUser({ email: "alice@example.com" });
      const updated = yield* store.setUserRole(created.id, "admin");
      assertEquals(updated.role, "admin");
      assertEquals(Option.getOrThrow(yield* store.findUser(created.id)).role, "admin");
    }),
  );

  it.effect("Workspaces -- a missing user reads as none", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      assertEquals(yield* store.findUser("nope"), Option.none());
      assertEquals(yield* store.findUserByEmail("nobody@example.com"), Option.none());
    }),
  );

  it.effect("Workspaces -- a duplicate email is rejected", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      yield* store.createUser({ email: "bob@example.com" });
      const outcome = yield* Effect.result(store.createUser({ email: "bob@example.com" }));
      if (Result.isSuccess(outcome)) {
        throw new Error("a duplicate email was accepted");
      }
      assertInstanceOf(outcome.failure, UserEmailTakenError);
    }),
  );

  it.effect("Workspaces -- emails match regardless of case", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const bob = yield* store.createUser({ email: "bob@example.com" });
      assertEquals(Option.getOrThrow(yield* store.findUserByEmail("Bob@Example.com")).id, bob.id);
      const outcome = yield* Effect.result(store.createUser({ email: "BOB@example.com" }));
      if (Result.isSuccess(outcome)) {
        throw new Error("an email differing only in case was accepted");
      }
      assertInstanceOf(outcome.failure, UserEmailTakenError);
    }),
  );

  // workspaces
  it.effect("Workspaces -- createWorkspace adds the owner membership", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const owner = yield* store.createUser({ email: "owner@example.com" });
      const ws = yield* store.createWorkspace("Essays", owner.id);
      assertEquals(ws.name, "Essays");
      assertEquals(ws.createdBy, owner.id);

      assertEquals(yield* roleOf(ws.id, owner.id), "owner");
    }),
  );

  it.effect("Workspaces -- listWorkspacesForUser returns memberships", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const alice = yield* store.createUser({ email: "alice@example.com" });
      const bob = yield* store.createUser({ email: "bob@example.com" });

      const ws1 = yield* store.createWorkspace("One", alice.id);
      const ws2 = yield* store.createWorkspace("Two", alice.id);
      yield* store.createWorkspace("Bobs", bob.id);

      const forAlice = yield* store.listWorkspacesForUser(alice.id);
      assertEquals(
        forAlice.map(({ workspace }) => workspace.id).toSorted(),
        [ws1.id, ws2.id].toSorted(),
      );
      assertEquals(
        forAlice.map(({ role }) => role),
        ["owner", "owner"],
      );
      assertEquals((yield* store.listWorkspacesForUser(bob.id)).length, 1);

      yield* store.addMember(ws1.id, bob.id, "editor");
      const forBob = yield* store.listWorkspacesForUser(bob.id);
      assertEquals(forBob.find(({ workspace }) => workspace.id === ws1.id)?.role, "editor");
    }),
  );

  // members
  it.effect("Workspaces -- addMember + listMembers", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const owner = yield* store.createUser({ email: "owner@example.com" });
      const editor = yield* store.createUser({ email: "editor@example.com" });
      const ws = yield* store.createWorkspace("WS", owner.id);

      const member = yield* store.addMember(ws.id, editor.id, "editor");
      assertEquals(member.role, "editor");
      const members: ReadonlyArray<WorkspaceMember> = yield* store.listMembers(ws.id);
      assertEquals(members.length, 2);
      assertEquals(members.find((m) => m.userId === editor.id)?.role, "editor");
    }),
  );

  it.effect("Workspaces -- addMember upserts the role", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const owner = yield* store.createUser({ email: "owner@example.com" });
      const user = yield* store.createUser({ email: "user@example.com" });
      const ws = yield* store.createWorkspace("WS", owner.id);

      yield* store.addMember(ws.id, user.id, "editor");
      yield* store.addMember(ws.id, user.id, "owner");

      assertEquals(yield* roleOf(ws.id, user.id), "owner");
      assertEquals((yield* store.listMembers(ws.id)).length, 2);
    }),
  );

  it.effect("Workspaces -- removeMember", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const owner = yield* store.createUser({ email: "owner@example.com" });
      const user = yield* store.createUser({ email: "user@example.com" });
      const ws = yield* store.createWorkspace("WS", owner.id);
      yield* store.addMember(ws.id, user.id, "editor");

      assertEquals(yield* store.removeMember(ws.id, user.id), true);
      assertEquals(yield* roleOf(ws.id, user.id), undefined);
      assertEquals(yield* store.removeMember(ws.id, user.id), false);
    }),
  );

  // access checks
  it.effect("Workspaces -- hasAccess", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const owner = yield* store.createUser({ email: "owner@example.com" });
      const editor = yield* store.createUser({ email: "editor@example.com" });
      const outsider = yield* store.createUser({ email: "outsider@example.com" });
      const ws = yield* store.createWorkspace("WS", owner.id);
      yield* store.addMember(ws.id, editor.id, "editor");

      // Any member has access.
      assertEquals(yield* store.hasAccess(ws.id, owner.id), true);
      assertEquals(yield* store.hasAccess(ws.id, editor.id), true);
      assertEquals(yield* store.hasAccess(ws.id, outsider.id), false);

      // Editor requirement: owners and editors both satisfy it.
      assertEquals(yield* store.hasAccess(ws.id, owner.id, "editor"), true);
      assertEquals(yield* store.hasAccess(ws.id, editor.id, "editor"), true);
      assertEquals(yield* store.hasAccess(ws.id, outsider.id, "editor"), false);

      // Owner requirement: only owners satisfy it.
      assertEquals(yield* store.hasAccess(ws.id, owner.id, "owner"), true);
      assertEquals(yield* store.hasAccess(ws.id, editor.id, "owner"), false);
    }),
  );

  // last-owner guard
  it.effect("Workspaces -- the last owner cannot be removed", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const owner = yield* store.createUser({ email: "owner@example.com" });
      const ws = yield* store.createWorkspace("WS", owner.id);

      const outcome = yield* Effect.result(store.removeMember(ws.id, owner.id));
      if (Result.isSuccess(outcome)) {
        throw new Error("the last owner was removed");
      }
      assertInstanceOf(outcome.failure, LastOwnerError);
      // Owner is still a member.
      assertEquals(yield* roleOf(ws.id, owner.id), "owner");
    }),
  );

  it.effect("Workspaces -- the last owner cannot be demoted via addMember", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const owner = yield* store.createUser({ email: "owner@example.com" });
      const ws = yield* store.createWorkspace("WS", owner.id);

      const outcome = yield* Effect.result(store.addMember(ws.id, owner.id, "editor"));
      if (Result.isSuccess(outcome)) {
        throw new Error("the last owner was demoted");
      }
      assertInstanceOf(outcome.failure, LastOwnerError);
      assertEquals(yield* roleOf(ws.id, owner.id), "owner");
    }),
  );

  it.effect("Workspaces -- an owner can be removed when another owner exists", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const a = yield* store.createUser({ email: "a@example.com" });
      const b = yield* store.createUser({ email: "b@example.com" });
      const ws = yield* store.createWorkspace("WS", a.id);
      yield* store.addMember(ws.id, b.id, "owner");

      assertEquals(yield* store.removeMember(ws.id, a.id), true);
      assertEquals(yield* roleOf(ws.id, a.id), undefined);
      assertEquals(yield* roleOf(ws.id, b.id), "owner");
    }),
  );

  it.effect("Workspaces -- deleteWorkspace hides the workspace from listings and access", () =>
    Effect.gen(function* () {
      const store = yield* Workspaces;
      const owner = yield* store.createUser({ email: "owner@example.com" });
      const editor = yield* store.createUser({ email: "editor@example.com" });
      const kept = yield* store.createWorkspace("Kept", owner.id);
      const gone = yield* store.createWorkspace("Gone", owner.id);
      yield* store.addMember(gone.id, editor.id, "editor");

      assertEquals(yield* store.deleteWorkspace(gone.id, owner.id), true);

      assertEquals(
        (yield* store.listWorkspacesForUser(owner.id)).map(({ workspace }) => workspace.id),
        [kept.id],
      );
      assertEquals(yield* store.listWorkspacesForUser(editor.id), []);
      assertEquals(yield* store.hasAccess(gone.id, owner.id), false);
      assertEquals(yield* store.hasAccess(gone.id, editor.id), false);
      assertEquals(yield* store.hasAccess(kept.id, owner.id, "owner"), true);

      // the memberships stay for a restore
      assertEquals((yield* store.listMembers(gone.id)).length, 2);
    }),
  );

  it.effect(
    "Workspaces -- deleteWorkspace is false for a missing or already deleted workspace",
    () =>
      Effect.gen(function* () {
        const store = yield* Workspaces;
        const owner = yield* store.createUser({ email: "owner@example.com" });
        const ws = yield* store.createWorkspace("Gone", owner.id);

        assertEquals(yield* store.deleteWorkspace("nope", owner.id), false);
        assertEquals(yield* store.deleteWorkspace(ws.id, owner.id), true);
        assertEquals(yield* store.deleteWorkspace(ws.id, owner.id), false);
      }),
  );
});
