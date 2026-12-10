import { layer } from "@effect/vitest";
import { Effect, Stdio, Stream } from "effect";

import { serve } from "./server.ts";
import { Folder, layerTest } from "./testing.ts";

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("serve returns when the client closes stdin", () =>
    Effect.gen(function* () {
      yield* serve(yield* Folder);
    }).pipe(Effect.provide(Stdio.layerTest({ stdin: Stream.empty }))),
  );
});
