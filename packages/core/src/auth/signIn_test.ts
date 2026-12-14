import { layer } from "@effect/vitest";
import { assertEquals, assertInstanceOf } from "@std/assert";
import { Effect, Layer, Option } from "effect";

import { testLayerD1 } from "#/d1/testing.ts";
import { layerInvitesD1 } from "#/invites/invites_d1.ts";
import { Invites } from "#/invites/service.ts";
import { Workspaces } from "#/workspace/service.ts";
import { layerWorkspacesD1 } from "#/workspace/workspaces_d1.ts";

import { NotInvitedError, signInUser } from "./signIn.ts";

const layerTest = testLayerD1(Layer.mergeAll(layerInvitesD1, layerWorkspacesD1));

const userOf = (email: string) => Workspaces.use((workspaces) => workspaces.findUserByEmail(email));

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("signInUser -- an email without an invite gets no user", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(signInUser({ email: "ann@example.com" }));
      assertInstanceOf(error, NotInvitedError);
      assertEquals(error.email, "ann@example.com");
      assertEquals(yield* userOf("ann@example.com"), Option.none());
    }),
  );

  it.effect("signInUser -- an invited email gets a user with its profile", () =>
    Effect.gen(function* () {
      yield* Invites.use((invites) => invites.invite("ann@example.com"));
      const user = yield* signInUser({ email: "Ann@example.com", name: "Ann" });
      assertEquals(user.name, Option.some("Ann"));
      assertEquals(
        Option.map(yield* userOf("ann@example.com"), ({ id }) => id),
        Option.some(user.id),
      );
    }),
  );

  it.effect("signInUser -- an existing user needs no invite, and gets the new profile", () =>
    Effect.gen(function* () {
      const created = yield* Effect.orDie(
        Workspaces.use((workspaces) => workspaces.createUser({ email: "ann@example.com" })),
      );
      const user = yield* signInUser({ email: "ann@example.com", name: "Ann", picture: "a.png" });
      assertEquals(user.id, created.id);
      assertEquals([user.name, user.picture], [Option.some("Ann"), Option.some("a.png")]);
    }),
  );
});
