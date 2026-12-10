import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { expect, test } from "vitest";

import { createFakeModel } from "#/model/testing.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { RunDrivers } from "./drivers.ts";
import { layerLocalDrivers, layerWakeStaleRuns, LocalDrivers } from "./drivers_local.ts";
import { ReviewPacing } from "./pipeline/pacing.ts";
import { ReviewRuns } from "./service.ts";
import { reviewedFile, runInWorkspace } from "./testing.ts";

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

test("layerLocalDrivers -- a second wake does not start a second drive", async () => {
  await runInWorkspace(() =>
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
    }).pipe(Effect.provide(TestClock.layer())),
  );
});

test("layerLocalDrivers -- tries again after a crash", async () => {
  await runInWorkspace(() =>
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
    }).pipe(Effect.provide(TestClock.layer())),
  );
});

test("layerLocalDrivers -- takes over a run when the lease of another driver expires", async () => {
  await runInWorkspace(() =>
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
    }).pipe(Effect.provide(TestClock.layer())),
  );
});

test("layerLocalDrivers -- stops driving when released", async () => {
  await runInWorkspace(() =>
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
    }).pipe(Effect.provide(TestClock.layer())),
  );
});

test("LocalDrivers.join -- returns at once for a run without a drive", async () => {
  await runInWorkspace(() => withDrivers(join("unknown")));
});

test("layerWakeStaleRuns -- resumes a run once the lease of its last driver expires", async () => {
  await runInWorkspace(() =>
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
    }).pipe(Effect.provide(TestClock.layer())),
  );
});
