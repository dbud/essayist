import { Effect, Option } from "effect";
import { expect, test } from "vitest";

import { testLayerD1 } from "#/d1/testing.ts";

import { ensureUser, ensureWorkspace } from "./ensure.ts";
import { Workspaces } from "./service.ts";
import { layerWorkspacesD1 } from "./workspaces_d1.ts";

const run = <A, E>(program: Effect.Effect<A, E, Workspaces>) =>
  Effect.runPromise(Effect.provide(program, testLayerD1(layerWorkspacesD1)));

test("ensureUser -- creates a user once and keeps its profile", async () => {
  await run(
    Effect.gen(function* () {
      const first = yield* ensureUser({ email: "a@example.com", name: "First" });
      const second = yield* ensureUser({ email: "a@example.com", name: "Second" });

      expect([first.created, second.created]).toEqual([true, false]);
      expect(second.user).toEqual(first.user);
    }),
  );
});

test("ensureUser -- returns the user of a concurrent call", async () => {
  await run(
    Effect.gen(function* () {
      const workspaces = yield* Workspaces;
      const existing = yield* workspaces.createUser({ email: "a@example.com" });
      let lookups = 0;
      const raced = Workspaces.of({
        ...workspaces,
        // the first lookup runs before the other call creates the user
        getUserByEmail: (email) =>
          lookups++ === 0 ? Effect.succeed(Option.none()) : workspaces.getUserByEmail(email),
      });

      const { user, created } = yield* Effect.provideService(
        ensureUser({ email: "a@example.com" }),
        Workspaces,
        raced,
      );

      expect(user).toEqual(existing);
      expect(created).toBe(false);
    }),
  );
});

test("ensureWorkspace -- creates a workspace once per name and user", async () => {
  await run(
    Effect.gen(function* () {
      const a = yield* ensureUser({ email: "a@example.com" });
      const b = yield* ensureUser({ email: "b@example.com" });
      const first = yield* ensureWorkspace("Essays", a.user.id);
      const again = yield* ensureWorkspace("Essays", a.user.id);
      const renamed = yield* ensureWorkspace("Notes", a.user.id);
      const other = yield* ensureWorkspace("Essays", b.user.id);

      expect(again.id).toBe(first.id);
      expect(new Set([first.id, renamed.id, other.id]).size).toBe(3);
    }),
  );
});
