import { layer } from "@effect/vitest";
import { assertEquals } from "@std/assert";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";

import { testLayerD1 } from "#/d1/testing.ts";

import { layerInvitesD1 } from "./invites_d1.ts";
import { Invites } from "./service.ts";

layer(testLayerD1(layerInvitesD1), { buildPerTest: true })((it) => {
  it.effect("Invites -- an invited email is invited, in any case", () =>
    Effect.gen(function* () {
      const invites = yield* Invites;
      yield* invites.invite("ann@example.com");
      assertEquals(yield* invites.isInvited("Ann@Example.com"), true);
      assertEquals(yield* invites.isInvited("bob@example.com"), false);
    }),
  );

  it.effect("Invites -- inviting again keeps the first invite", () =>
    Effect.gen(function* () {
      const invites = yield* Invites;
      const first = yield* invites.invite("ann@example.com");
      yield* TestClock.adjust(Duration.seconds(1));
      assertEquals(yield* invites.invite("ANN@example.com"), first);
      assertEquals(yield* invites.listInvites(), [first]);
    }),
  );

  it.effect("Invites -- uninviting removes the invite and says whether there was one", () =>
    Effect.gen(function* () {
      const invites = yield* Invites;
      yield* invites.invite("ann@example.com");
      assertEquals(yield* invites.uninvite("ann@example.com"), true);
      assertEquals(yield* invites.uninvite("ann@example.com"), false);
      assertEquals(yield* invites.isInvited("ann@example.com"), false);
    }),
  );

  it.effect("Invites -- lists the invites oldest first", () =>
    Effect.gen(function* () {
      const invites = yield* Invites;
      yield* invites.invite("bob@example.com");
      yield* TestClock.adjust(Duration.seconds(1));
      yield* invites.invite("ann@example.com");
      assertEquals(
        (yield* invites.listInvites()).map(({ email }) => email),
        ["bob@example.com", "ann@example.com"],
      );
    }),
  );
});
