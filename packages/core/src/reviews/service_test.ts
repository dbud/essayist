import { layer } from "@effect/vitest";
import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { DateTime, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";

import { Files } from "#/files/service.ts";
import { FileMissingError } from "#/files/types.ts";
import { Marks } from "#/marks/service.ts";

import { ReviewRunActiveError, ReviewRunMissingError, ReviewRuns } from "./service.ts";
import { inOtherWorkspace, layerTestWorkspace, reviewedFile, summaryOf } from "./testing.ts";
import { TraceEvents } from "./trace/service.ts";
import { NOTHING_TO_RUN, type CompiledPass } from "./types.ts";

const lease = (owner: string) => ({ owner, staleMs: 60_000 });

/** Save a second version of essay.md. */
const writeAgain = Files.use((files) => files.writeAt("essay.md", "hello again")).pipe(
  Effect.map(({ version }) => version.id),
);

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("ReviewRuns -- createRun starts a running run that getRun reads back", () =>
    Effect.gen(function* () {
      const { file, version, run } = yield* reviewedFile();
      assertEquals(run.status, "running");
      assertEquals([run.fileId, run.versionId], [file.id, version.id]);
      assertEquals(run.completedAt, Option.none());
      const fetched = yield* ReviewRuns.use((runs) => runs.getRun(run.id));
      assertEquals(fetched, run);
    }),
  );

  it.effect(
    "ReviewRuns.getCompiledPass -- reads back the graph and plan of a run, in step order",
    () =>
      Effect.gen(function* () {
        const { file, version, run } = yield* reviewedFile();
        const runs = yield* ReviewRuns;
        yield* runs.failRun(run.id, "done");
        const compiled: CompiledPass = {
          graph: { nodes: [{ id: "essay", kind: "essay", dependsOn: [], config: {} }] },
          plan: new Map([
            ["synthesize", ["synthesize"]],
            ["analyze", ["analyze.call", "analyze"]],
          ]),
          result: { step: "synthesize", type: "summary" },
        };

        const started = yield* runs.createRun({
          fileId: file.id,
          versionId: version.id,
          reviewPassId: "pass",
          compiled,
        });

        const stored = yield* runs.getCompiledPass(started.id);
        assertEquals(stored.graph, compiled.graph);
        assertEquals([...stored.plan], [...compiled.plan]);
        assertEquals(stored.result, { step: "synthesize", type: "summary" });
        assertInstanceOf(yield* Effect.flip(runs.getCompiledPass("nope")), ReviewRunMissingError);
      }),
  );

  it.effect("ReviewRuns.createRun -- a version outside the workspace fails as missing", () =>
    Effect.gen(function* () {
      const { file, version, run } = yield* reviewedFile();
      yield* ReviewRuns.use((runs) => runs.failRun(run.id, "done"));
      const input = {
        fileId: file.id,
        versionId: version.id,
        reviewPassId: "pass",
        compiled: NOTHING_TO_RUN,
      };
      const error = yield* Effect.flip(
        inOtherWorkspace(ReviewRuns.use((runs) => runs.createRun(input))),
      );
      assertInstanceOf(error, FileMissingError);
      const unknown = { ...input, versionId: "nope" };
      assertInstanceOf(
        yield* Effect.flip(ReviewRuns.use((runs) => runs.createRun(unknown))),
        FileMissingError,
      );
    }),
  );

  it.effect("ReviewRuns.createRun -- refuses a second running run on a file, naming it", () =>
    Effect.gen(function* () {
      const { file, version, run } = yield* reviewedFile();
      const error = yield* Effect.flip(
        ReviewRuns.use((runs) =>
          runs.createRun({
            fileId: file.id,
            versionId: version.id,
            reviewPassId: "pass",
            compiled: NOTHING_TO_RUN,
          }),
        ),
      );
      assertInstanceOf(error, ReviewRunActiveError);
      assertEquals(error.runId, run.id);
    }),
  );

  it.effect("ReviewRuns.createRun -- another file, or the same file once settled, can start", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const first = yield* reviewedFile("a", "a.md");
      yield* reviewedFile("b", "b.md");
      yield* runs.failRun(first.run.id, "boom");
      const again = yield* runs.createRun({
        fileId: first.file.id,
        versionId: first.version.id,
        reviewPassId: "pass",
        compiled: NOTHING_TO_RUN,
      });
      assertEquals(again.status, "running");
    }),
  );

  it.effect("ReviewRuns.listRuns -- newest first, by file, within the workspace", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const a = yield* reviewedFile("a", "a.md");
      yield* TestClock.adjust(Duration.seconds(1));
      const b = yield* reviewedFile("b", "b.md");
      assertEquals(
        (yield* runs.listRuns()).map((run) => run.id),
        [b.run.id, a.run.id],
      );
      assertEquals(
        (yield* runs.listRuns(a.file.id)).map((run) => run.id),
        [a.run.id],
      );
      assertEquals(yield* inOtherWorkspace(runs.listRuns()), []);
    }),
  );

  it.effect("ReviewRuns -- completeRun and failRun settle the run", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const a = yield* reviewedFile("a", "a.md");
      const b = yield* reviewedFile("b", "b.md");
      const completed = yield* runs.completeRun(a.run.id, summaryOf("Good draft."));
      assertEquals(completed.status, "completed");
      assertEquals(completed.result, Option.some(summaryOf("Good draft.")));
      assert(Option.isSome(completed.completedAt));
      const failed = yield* runs.failRun(b.run.id, "boom");
      assertEquals([failed.status, failed.error], ["failed", Option.some("boom")]);
      const c = yield* reviewedFile("c", "c.md");
      const bare = yield* runs.completeRun(c.run.id);
      assertEquals([bare.status, bare.result], ["completed", Option.none()]);
    }),
  );

  it.effect("ReviewRuns -- an unknown run, or one in another workspace, is missing", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const { run } = yield* reviewedFile();
      for (const failure of [
        Effect.flip(runs.getRun("nope")),
        Effect.flip(runs.completeRun("nope", summaryOf("ok"))),
        Effect.flip(runs.failRun("nope", "boom")),
        Effect.flip(inOtherWorkspace(runs.getRun(run.id))),
        Effect.flip(inOtherWorkspace(runs.failRun(run.id, "boom"))),
      ]) {
        assertInstanceOf(yield* failure, ReviewRunMissingError);
      }
    }),
  );

  it.effect("ReviewRuns.claimRun -- leases a running run, not one elsewhere or settled", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const a = yield* reviewedFile("a", "a.md");
      const claimed = yield* runs.claimRun(a.run.id, lease("driver-a"));
      assertEquals(
        Option.map(claimed, (run) => run.leaseOwner),
        Option.some(Option.some("driver-a")),
      );
      assertEquals(
        yield* inOtherWorkspace(runs.claimRun(a.run.id, lease("driver-b"))),
        Option.none(),
      );
      assertEquals(yield* runs.claimRun("nope", lease("driver-a")), Option.none());

      const b = yield* reviewedFile("b", "b.md");
      yield* runs.completeRun(b.run.id, summaryOf("ok"));
      assertEquals(yield* runs.claimRun(b.run.id, lease("driver-a")), Option.none());
    }),
  );

  it.effect("ReviewRuns.claimRun -- a live lease holds, and goes stale with the clock", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const { run } = yield* reviewedFile();
      yield* runs.claimRun(run.id, lease("driver-a"));
      assertEquals(yield* runs.claimRun(run.id, lease("driver-b")), Option.none());
      // the owner may claim again, which renews
      assert(Option.isSome(yield* runs.claimRun(run.id, lease("driver-a"))));

      yield* TestClock.adjust(Duration.minutes(2));
      const takeover = yield* runs.claimRun(run.id, lease("driver-b"));
      assertEquals(
        Option.map(takeover, (claimed) => claimed.leaseOwner),
        Option.some(Option.some("driver-b")),
      );
      assertEquals(
        Option.flatMap(takeover, (claimed) => claimed.heartbeatAt).pipe(
          Option.map(DateTime.toEpochMillis),
        ),
        Option.some(DateTime.toEpochMillis(yield* DateTime.now)),
      );
    }),
  );

  it.effect("ReviewRuns.heartbeatRun -- renews only the lease of its owner", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const { run } = yield* reviewedFile();
      assertEquals(yield* runs.heartbeatRun(run.id, "driver-a"), false);
      yield* runs.claimRun(run.id, lease("driver-a"));
      assertEquals(yield* runs.heartbeatRun(run.id, "driver-a"), true);
      assertEquals(yield* runs.heartbeatRun(run.id, "driver-b"), false);
      assertEquals(yield* runs.heartbeatRun("nope", "driver-a"), false);
    }),
  );

  it.effect("ReviewRuns -- settling a run releases its lease", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const a = yield* reviewedFile("a", "a.md");
      const b = yield* reviewedFile("b", "b.md");
      yield* runs.claimRun(a.run.id, lease("driver-a"));
      yield* runs.claimRun(b.run.id, lease("driver-a"));
      for (const settled of [
        yield* runs.completeRun(a.run.id, summaryOf("ok")),
        yield* runs.failRun(b.run.id, "boom"),
      ]) {
        assertEquals([settled.leaseOwner, settled.heartbeatAt], [Option.none(), Option.none()]);
      }
    }),
  );

  it.effect("ReviewRuns.deleteRun -- deletes the run with its trace and marks", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const { run } = yield* reviewedFile();
      yield* Marks.use((marks) =>
        marks.save({
          runId: run.id,
          selectedText: "hello",
          offset: 0,
          length: 5,
          beforeContext: "",
          afterContext: " world",
          comment: "a note",
          label: "grammar",
        }),
      );
      yield* TraceEvents.use((traces) =>
        traces.append(run.id, { seq: 0, at: 0, type: "node_start", nodeId: "essay" }),
      );
      yield* runs.completeRun(run.id, summaryOf("ok"));

      yield* runs.deleteRun(run.id);
      assertInstanceOf(yield* Effect.flip(runs.getRun(run.id)), ReviewRunMissingError);
      assertEquals(yield* Marks.use((marks) => marks.listMarks(run.id)), []);
      assertEquals(yield* TraceEvents.use((traces) => traces.listEvents(run.id)), []);
      assertInstanceOf(yield* Effect.flip(runs.deleteRun(run.id)), ReviewRunMissingError);
    }),
  );

  it.effect("ReviewRuns.deleteRun -- refuses a running run", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const { run } = yield* reviewedFile();
      assertInstanceOf(yield* Effect.flip(runs.deleteRun(run.id)), ReviewRunActiveError);
      assertEquals((yield* runs.getRun(run.id)).status, "running");
    }),
  );

  it.effect("ReviewRuns.deleteRuns -- deletes the runs of a file, or of a single version", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const { file, version, run: first } = yield* reviewedFile();
      yield* runs.completeRun(first.id, summaryOf("ok"));
      const second = yield* writeAgain;
      const later = yield* runs.createRun({
        fileId: file.id,
        versionId: second,
        reviewPassId: "p",
        compiled: NOTHING_TO_RUN,
      });
      yield* runs.completeRun(later.id, summaryOf("ok"));
      const elsewhere = yield* reviewedFile("b", "b.md");

      assertEquals(yield* runs.deleteRuns(file.id, version.id), 1);
      assertEquals(
        (yield* runs.listRuns(file.id)).map((run) => run.id),
        [later.id],
      );
      assertEquals(yield* runs.deleteRuns(file.id), 1);
      assertEquals(yield* runs.listRuns(file.id), []);
      assertEquals(
        (yield* runs.listRuns()).map((run) => run.id),
        [elsewhere.run.id],
      );
    }),
  );

  it.effect("ReviewRuns.deleteRuns -- a running run in scope refuses and deletes nothing", () =>
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const { file, version, run: first } = yield* reviewedFile();
      yield* runs.completeRun(first.id, summaryOf("ok"));
      const second = yield* writeAgain;
      const running = yield* runs.createRun({
        fileId: file.id,
        versionId: second,
        reviewPassId: "p",
        compiled: NOTHING_TO_RUN,
      });

      const error = yield* Effect.flip(runs.deleteRuns(file.id));
      assertInstanceOf(error, ReviewRunActiveError);
      assertEquals(error.runId, running.id);
      assertEquals((yield* runs.listRuns(file.id)).length, 2);
      // the running run is on another version, so the first version can still be cleared
      assertEquals(yield* runs.deleteRuns(file.id, version.id), 1);
    }),
  );
});
