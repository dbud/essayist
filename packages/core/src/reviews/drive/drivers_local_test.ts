import { expect, layer } from "@effect/vitest";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";

import { createFakeModel } from "#/model/testing.ts";
import { ReviewRuns } from "#/reviews/service.ts";
import { layerTestWorkspace, reviewedFile } from "#/reviews/testing.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { RunDrivers } from "./drivers.ts";
import { layerLocalDrivers, layerWakeStaleRuns, LocalDrivers } from "./drivers_local.ts";
import { ReviewPacing } from "./pacing.ts";

const PACING = { heartbeatMs: 1_000, staleMs: 3_000, retryMs: 5_000 };

const withDrivers = <A, E, R>(program: Effect.Effect<A, E, R>) =>
  program.pipe(
    Effect.provide(layerLocalDrivers),
    Effect.provide(createFakeModel([]).model),
    Effect.provideService(ReviewPacing, PACING),
  );

const wake = (runId: string) =>
  Effect.gen(function* () {
    const { wsId } = yield* WorkspaceId;
    yield* RunDrivers.use((drivers) => drivers.wake({ runId, wsId }));
  });

const join = (runId: string) => LocalDrivers.use((drivers) => drivers.join(runId));

const statusOf = (runId: string) =>
  ReviewRuns.use((runs) => runs.getRun(runId)).pipe(Effect.map(({ status }) => status));

const claimElsewhere = (runId: string) =>
  ReviewRuns.use((runs) =>
    runs.claimRun(runId, { owner: "another driver", staleMs: PACING.staleMs }),
  );

/** Counts the calls of `claimRun`. The first `defects` calls crash. */
const countingClaims = (counter: { claims: number }, defects = 0) =>
  Effect.map(ReviewRuns, (runs) =>
    ReviewRuns.of({
      ...runs,
      claimRun: (runId, lease) =>
        Effect.suspend(() => {
          counter.claims += 1;
          return counter.claims <= defects
            ? Effect.die(new Error("no database"))
            : runs.claimRun(runId, lease);
        }),
    }),
  );

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("layerLocalDrivers -- a second wake does not start a second drive", () =>
    Effect.gen(function* () {
      const { run } = yield* reviewedFile();
      yield* claimElsewhere(run.id);
      const counter = { claims: 0 };

      yield* Effect.gen(function* () {
        yield* wake(run.id);
        yield* TestClock.adjust(Duration.millis(1));
        yield* wake(run.id);
        yield* TestClock.adjust(Duration.millis(1));
        expect(counter.claims).toBe(1);
      }).pipe(withDrivers, Effect.provideServiceEffect(ReviewRuns, countingClaims(counter)));
    }),
  );

  it.effect("layerLocalDrivers -- tries again after a crash", () =>
    Effect.gen(function* () {
      const { run } = yield* reviewedFile();
      const counter = { claims: 0 };

      yield* Effect.gen(function* () {
        yield* wake(run.id);
        yield* TestClock.adjust(Duration.millis(PACING.retryMs));
        yield* join(run.id);
      }).pipe(withDrivers, Effect.provideServiceEffect(ReviewRuns, countingClaims(counter, 1)));

      expect(yield* statusOf(run.id)).toBe("completed");
      expect(counter.claims).toBe(2);
    }),
  );

  it.effect("layerLocalDrivers -- takes over a run when the lease of another driver expires", () =>
    Effect.gen(function* () {
      const { run } = yield* reviewedFile();
      yield* claimElsewhere(run.id);

      yield* Effect.gen(function* () {
        yield* wake(run.id);
        yield* TestClock.adjust(Duration.millis(PACING.retryMs - 1));
        expect(yield* statusOf(run.id)).toBe("running");
        yield* TestClock.adjust(Duration.millis(1));
        yield* join(run.id);
      }).pipe(withDrivers);

      expect(yield* statusOf(run.id)).toBe("completed");
    }),
  );

  it.effect("layerLocalDrivers -- stops driving when released", () =>
    Effect.gen(function* () {
      const { run } = yield* reviewedFile();
      yield* claimElsewhere(run.id);
      const counter = { claims: 0 };

      yield* Effect.gen(function* () {
        yield* wake(run.id);
        yield* TestClock.adjust(Duration.millis(1));
      }).pipe(withDrivers, Effect.provideServiceEffect(ReviewRuns, countingClaims(counter)));
      yield* TestClock.adjust(Duration.millis(2 * PACING.retryMs));

      expect(counter.claims).toBe(1);
      expect(yield* statusOf(run.id)).toBe("running");
    }),
  );

  it.effect("LocalDrivers.join -- returns at once for a run without a drive", () =>
    withDrivers(join("unknown")),
  );

  it.effect("layerWakeStaleRuns -- resumes a run once the lease of its last driver expires", () =>
    Effect.gen(function* () {
      const { run } = yield* reviewedFile();
      yield* claimElsewhere(run.id);

      yield* Effect.gen(function* () {
        yield* TestClock.adjust(Duration.millis(PACING.staleMs));
        expect(yield* statusOf(run.id)).toBe("running");
        yield* TestClock.adjust(Duration.seconds(15));
        yield* join(run.id);
        expect(yield* statusOf(run.id)).toBe("completed");
      }).pipe(Effect.provide(layerWakeStaleRuns), withDrivers);
    }),
  );
});
