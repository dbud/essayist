import { expect, layer } from "@effect/vitest";
import { Effect, Layer, Result } from "effect";

import { Files } from "#/files/service.ts";
import { FileMissingError } from "#/files/types.ts";
import { createFakeModel, type FakeRound, providerError } from "#/model/testing.ts";
import { readPass } from "#/reviews/pass/check.ts";
import { compilePass } from "#/reviews/pass/compile.ts";
import { ReviewRuns } from "#/reviews/service.ts";
import { collectReports, layerTestWorkspace, reviewedFile } from "#/reviews/testing.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { driveReviewRun } from "./drive.ts";
import { noopObserver } from "./observer/noop.ts";
import type { ReviewObserver } from "./observer/types.ts";
import { DEFAULT_REVIEW_PACING, ReviewPacing } from "./pacing.ts";

const layerTest = Layer.mergeAll(
  layerTestWorkspace,
  Layer.succeed(ReviewPacing, DEFAULT_REVIEW_PACING),
);

const ONE_STEP = compilePass(
  Result.getOrThrow(
    readPass(`
name: One step
models: [m/a]
result: summary
steps:
  summary:
    prompt: "Summarize {{essay}}"
    output: summary
`),
  ),
);

/** Drives a new run, and returns whether it settled and what was reported. */
const drive = (
  observer: ReviewObserver,
  runs: Partial<typeof ReviewRuns.Service> = {},
  replies: readonly FakeRound[] = [],
) =>
  Effect.gen(function* () {
    const { run } = yield* reviewedFile();
    const { wsId } = yield* WorkspaceId;
    const { reports, layer: layerReports } = collectReports();
    const settled = yield* driveReviewRun({ runId: run.id, wsId }, observer).pipe(
      Effect.provideServiceEffect(
        ReviewRuns,
        Effect.map(ReviewRuns, (stored) => ReviewRuns.of({ ...stored, ...runs })),
      ),
      Effect.provide([layerReports, createFakeModel(replies).model]),
    );
    return { settled, reports, ref: { runId: run.id, wsId } };
  });

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("driveReviewRun -- reports a crash, and can be tried again", () =>
    Effect.gen(function* () {
      const { settled, reports, ref } = yield* drive(noopObserver, {
        getCompiledPass: () => Effect.die(new Error("unreadable pass")),
      });
      expect(settled).toBe(false);
      expect(reports).toEqual([["unreadable pass", ref]]);
    }),
  );

  it.effect("driveReviewRun -- a run held by another driver is not reported", () =>
    Effect.gen(function* () {
      const { settled, reports } = yield* drive(noopObserver, {
        claimRun: () => Effect.succeedNone,
      });
      expect(settled).toBe(false);
      expect(reports).toEqual([]);
    }),
  );

  it.effect("driveReviewRun -- reports a crash of the observer, and settles the run", () =>
    Effect.gen(function* () {
      const { settled, reports, ref } = yield* drive({
        ...noopObserver,
        onSettled: () => Effect.die(new Error("no streams")),
      });
      expect(settled).toBe(true);
      expect(reports).toEqual([["no streams", ref]]);
    }),
  );

  it.effect("driveReviewRun -- reports a failed step with its node", () =>
    Effect.gen(function* () {
      const { settled, reports, ref } = yield* drive(
        noopObserver,
        { getCompiledPass: () => Effect.succeed(ONE_STEP) },
        [providerError("no credit", { retryable: false })],
      );
      expect(settled).toBe(true);
      expect(reports).toEqual([
        ["the model call failed: no credit", { ...ref, nodeId: "summary" }],
      ]);
    }),
  );

  it.effect("driveReviewRun -- a file deleted during its review is not reported", () =>
    Effect.gen(function* () {
      const { settled, reports } = yield* drive(noopObserver, {
        getCompiledPass: () => Effect.succeed(ONE_STEP),
      }).pipe(
        Effect.provideServiceEffect(
          Files,
          Effect.map(Files, (files) =>
            Files.of({ ...files, read: (fileId) => Effect.fail(new FileMissingError({ fileId })) }),
          ),
        ),
      );
      expect(settled).toBe(true);
      expect(reports).toEqual([]);
    }),
  );
});
