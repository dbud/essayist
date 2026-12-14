import { layer } from "@effect/vitest";
import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { Effect } from "effect";

import { ReviewConfig } from "#/config/service.ts";
import { ConfigMissingError, ReviewPass } from "#/config/types.ts";
import { Files } from "#/files/service.ts";
import { PassInvalidError } from "#/reviews/pass/document.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { RunDrivers } from "./drive/drivers.ts";
import { ReviewRunActiveError, ReviewRuns } from "./service.ts";
import { startReview } from "./start.ts";
import { layerTestWorkspace } from "./testing.ts";
import type { RunRef } from "./types.ts";

const PASS = `
name: Short review
models: [m/a]
result: summary
steps:
  summary:
    prompt: "Summarize {{essay}}"
    output: summary
`;

/** Calls `startReview` and records each wake in `woken`. */
const start = (fileId: string, woken: RunRef[] = []) =>
  Effect.provideService(startReview(fileId), RunDrivers, {
    wake: (ref) => Effect.sync(() => void woken.push(ref)),
  });

const activatePass = (document: string) =>
  ReviewConfig.use((config) =>
    Effect.andThen(
      config.saveReviewPass(new ReviewPass({ id: "p", name: "Pass", document })),
      config.setActiveReviewPass("p"),
    ),
  );

/** A file with an unsaved draft. */
const draftedFile = Effect.gen(function* () {
  const files = yield* Files;
  const { file, version } = yield* Effect.orDie(files.createAt("essay.md", "first"));
  yield* Effect.orDie(files.writeDraftContent(file.id, version.id, "second"));
  return file;
});

const versionCount = (fileId: string) =>
  Files.use((files) => files.listVersions(fileId)).pipe(Effect.map((versions) => versions.length));

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("startReview -- saves the draft and wakes a run of the active pass", () =>
    Effect.gen(function* () {
      yield* activatePass(PASS);
      const file = yield* draftedFile;

      const woken: RunRef[] = [];
      const run = yield* start(file.id, woken);

      assertEquals([run.status, run.reviewPassId], ["running", "p"]);
      assertEquals(yield* versionCount(file.id), 2);
      const compiled = yield* ReviewRuns.use((runs) => runs.getCompiledPass(run.id));
      assertEquals([...compiled.plan.keys()], ["summary"]);
      const { wsId } = yield* WorkspaceId;
      assertEquals(woken, [{ runId: run.id, wsId }]);
    }),
  );

  it.effect("startReview -- refuses without saving the draft", () =>
    Effect.gen(function* () {
      const file = yield* draftedFile;
      assertInstanceOf(yield* Effect.flip(start(file.id)), ConfigMissingError);

      yield* activatePass(PASS.replace("{{essay}}", "{{nowhere}}"));
      const invalid = yield* Effect.flip(start(file.id));
      assertInstanceOf(invalid, PassInvalidError);
      assert(invalid.problems.some((problem) => problem.includes("{{nowhere}}")));

      assertEquals(yield* versionCount(file.id), 1);
    }),
  );

  it.effect("startReview -- refuses while the file has a running review, naming it", () =>
    Effect.gen(function* () {
      yield* activatePass(PASS);
      const file = yield* draftedFile;
      const first = yield* start(file.id);

      const error = yield* Effect.flip(start(file.id));

      assertInstanceOf(error, ReviewRunActiveError);
      assertEquals(error.runId, first.id);
    }),
  );
});
