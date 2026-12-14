import { expect, layer } from "@effect/vitest";
import { Effect, Option } from "effect";

import { testLayerD1 } from "#/d1/testing.ts";

import { ensureUser, ensureWorkspace } from "./ensure.ts";
import { Workspaces } from "./service.ts";
import { layerWorkspacesD1 } from "./workspaces_d1.ts";

layer(testLayerD1(layerWorkspacesD1), { buildPerTest: true })((it) => {
  it.effect("ensureUser -- creates a user once and keeps its profile", () =>
    Effect.gen(function* () {
      const first = yield* ensureUser({ email: "a@example.com", name: "First" });
      const second = yield* ensureUser({ email: "a@example.com", name: "Second" });

      expect([first.created, second.created]).toEqual([true, false]);
      expect(second.user).toEqual(first.user);
    }),
  );

  it.effect("ensureUser -- returns the user of a concurrent call", () =>
    Effect.gen(function* () {
      const workspaces = yield* Workspaces;
      const existing = yield* workspaces.createUser({ email: "a@example.com" });
      let lookups = 0;
      const raced = Workspaces.of({
        ...workspaces,
        // the first lookup runs before the other call creates the user
        findUserByEmail: (email) =>
          lookups++ === 0 ? Effect.succeed(Option.none()) : workspaces.findUserByEmail(email),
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

  it.effect("ensureWorkspace -- creates a workspace once per name and user", () =>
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
