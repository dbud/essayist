import { layer } from "@effect/vitest";
import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { Duration, Effect, Layer, Option, Result } from "effect";
import { SqlClient } from "effect/sql/SqlClient";
import { TestClock } from "effect/testing";

import { Files } from "#/files/service.ts";
import type { NodeRun } from "#/flow/runner.ts";
import { Marks } from "#/marks/service.ts";
import { createFakeModel, providerError } from "#/model/testing.ts";
import { committedMarks } from "#/reviews/outputs/marks.ts";
import { type CheckedPass, readPass } from "#/reviews/pass/check.ts";
import { compilePass } from "#/reviews/pass/compile.ts";
import { ReviewRunMissingError, ReviewRuns } from "#/reviews/service.ts";
import { collectReports, layerTestWorkspace, reviewedFile } from "#/reviews/testing.ts";
import { TraceEvents } from "#/reviews/trace/service.ts";
import type { TraceEvent } from "#/reviews/trace/types.ts";
import type { CompiledPass, ReviewRun } from "#/reviews/types.ts";

import { noopObserver } from "./observer/noop.ts";
import { DEFAULT_REVIEW_PACING, ReviewPacing } from "./pacing.ts";
import { ReviewLeaseTakenError, resumeReviewRun } from "./runner.ts";

/** Reads a pass, failing the test with its problems. */
function checked(yaml: string): CheckedPass {
  const result = readPass(yaml);
  if (Result.isFailure(result)) throw new Error(result.failure.message);
  return result.success;
}

function compiled(yaml: string): CompiledPass {
  return compilePass(checked(yaml));
}

/** A text step, a marks step that reads its text and has a repair round, and a summary of the
 * marks. */
const FULL = compiled(`
name: Review
models: [m/a]
result: synthesize
labels:
  grammar: Grammar
steps:
  analyze:
    prompt: "Read it. {{essay}}"
    output: text
  mechanics:
    prompt: ["Mark it.", "{{labels}}", "Thesis: {{analyze.text}}", "{{essay}}"]
    output: marks
    labels: [grammar]
    repair:
      prompt: ["Repair these.", "{{rejected}}"]
  synthesize:
    prompt: "Summarize {{mechanics}}"
    output: summary
`);

/** A marks step and a summary of its marks, with or without a repair round. */
const marksPass = (repair: boolean) =>
  compiled(`
name: Marks
models: [m/a]
result: summary
labels:
  grammar: Grammar
steps:
  mechanics:
    prompt: ["Mark it.", "{{labels}}", "{{essay}}"]
    output: marks
    labels: [grammar]
${repair ? '    repair:\n      prompt: ["Repair these.", "{{rejected}}"]\n' : ""}  summary:
    prompt: "Summarize {{mechanics}}"
    output: summary
`);

/** A text step and a summary of it. */
const SHORT = compiled(`
name: Short
models: [m/a]
result: summary
steps:
  analyze:
    prompt: "Read it. {{essay}}"
    output: text
  summary:
    prompt: "Summarize {{analyze}}"
    output: summary
`);

/** A text step and a summary that does not depend on it. */
const INDEPENDENT = compiled(`
name: Independent
models: [m/a]
result: summary
steps:
  analyze:
    prompt: "Read it. {{essay}}"
    output: text
  summary:
    prompt: "Summarize {{essay}}"
    output: summary
`);

/** A summary step that reads the brief and the essay. */
const BRIEFED = compiled(`
name: Briefed
models: [m/a]
result: summary
steps:
  summary:
    prompt: ["{{brief}}", "{{essay}}"]
    output: summary
`);

/** A summary step that reads the files attached to the run. */
const ATTACHED = checked(`
name: Attached
models: [m/a]
result: summary
steps:
  summary:
    prompt: "{{attachments}}"
    output: summary
`);

/** A summary step reading the reviews given to the run. */
const READS_REVIEWS = checked(`
name: Reads reviews
models: [m/a]
result: summary
steps:
  summary:
    prompt: "{{reviews}}"
    output: summary
`);

const TEXT = '{"text":"Drafts are raw material."}';
const SUMMARY = '{"summary":"Solid draft."}';
const BRAVE = '{"marks":[{"selectedText":"brave","comment":"Good.","label":"grammar"}]}';
const GHOST = '{"marks":[{"selectedText":"ghost span","comment":"not there","label":"grammar"}]}';

const layerTest = Layer.merge(
  layerTestWorkspace,
  Layer.succeed(ReviewPacing, DEFAULT_REVIEW_PACING),
);

/** Creates a run of `pass` on a new essay, without driving it. */
const createRun = (pass: CompiledPass, essay: string) =>
  Effect.map(reviewedFile(essay, "essay.md", pass), ({ run }) => run);

const resume = (runId: string) => resumeReviewRun(runId, noopObserver);

/** Creates a run and drives it until it settles. */
const review = (pass: CompiledPass, essay: string) =>
  Effect.flatMap(createRun(pass, essay), ({ id }) => resume(id));

const claimElsewhere = (runId: string) =>
  ReviewRuns.use((runs) =>
    runs.claimRun(runId, { owner: "another driver", staleMs: DEFAULT_REVIEW_PACING.staleMs }),
  );

/** Sets a settled run back to running, as if its driver had stopped before settling it. */
const unsettle = (runId: string) =>
  SqlClient.use(
    (sql) => sql`UPDATE review_runs
      SET status = 'running', completedAt = NULL, result = NULL, error = NULL
      WHERE id = ${runId}`,
  );

const traceOf = (runId: string) => TraceEvents.use((traces) => traces.listEvents(runId));

const marksOf = (runId: string) => Marks.use((marks) => marks.listMarks(runId));

/** The event types of each node, in order. For a custom event, the type of its review event. */
function byNode(trace: TraceEvent[]): Record<string, string[]> {
  const grouped: Record<string, string[]> = {};
  for (const event of trace) {
    const type = event.type === "custom" ? event.event.type : event.type;
    grouped[event.nodeId] = [...(grouped[event.nodeId] ?? []), type];
  }
  return grouped;
}

function nodeEnd(trace: TraceEvent[], nodeId: string): NodeRun | undefined {
  const event = trace.find(
    (candidate) => candidate.type === "node_end" && candidate.nodeId === nodeId,
  );
  return event?.type === "node_end" ? event.run : undefined;
}

/** The counts of the placed and the rejected marks of each commit node. */
function commitSizes(trace: TraceEvent[], ...nodeIds: string[]) {
  return nodeIds.map((nodeId) => {
    const run = nodeEnd(trace, nodeId);
    if (run?.status !== "completed") return undefined;
    const { placed, rejected } = Result.getOrThrow(committedMarks(run.artifacts));
    return [placed.length, rejected.length];
  });
}

/** `ReviewRuns`, counting its heartbeats. */
const countingHeartbeats = (count: { renewed: number; refused: number }) =>
  Effect.map(ReviewRuns, (runs) =>
    ReviewRuns.of({
      ...runs,
      heartbeatRun: (runId, owner) =>
        Effect.tap(runs.heartbeatRun(runId, owner), (held) =>
          Effect.sync(() => {
            count[held ? "renewed" : "refused"] += 1;
          }),
        ),
    }),
  );

layer(layerTest, { buildPerTest: true })((it) => {
  it.effect("resumeReviewRun -- completes a pass with marks, a result, and a per-node trace", () =>
    Effect.gen(function* () {
      const { model, prompts } = createFakeModel([
        { text: TEXT, reasoning: "reading closely" },
        { text: BRAVE },
        { text: SUMMARY },
      ]);

      const run = yield* review(FULL, "hello brave world").pipe(Effect.provide(model));

      assertEquals(run.status, "completed");
      assertEquals(run.result, Option.some({ type: "summary", data: { summary: "Solid draft." } }));
      const marks = yield* marksOf(run.id);
      assertEquals(
        marks.map(({ selectedText, runId }) => [selectedText, runId]),
        [["brave", run.id]],
      );

      const trace = yield* traceOf(run.id);
      assertEquals(byNode(trace), {
        essay: ["node_start", "node_end"],
        analyze: ["node_start", "prompt", "model_call", "reasoning", "node_end"],
        "mechanics.call": ["node_start", "prompt", "model_call", "node_end"],
        "mechanics.commit": ["node_start", "node_end"],
        "mechanics.repair1": ["node_start", "node_end"],
        "mechanics.commit1": ["node_start", "node_end"],
        mechanics: ["node_start", "node_end"],
        synthesize: ["node_start", "prompt", "model_call", "node_end"],
      });
      assertEquals(nodeEnd(trace, "mechanics.repair1")?.status, "skipped");
      assertEquals(nodeEnd(trace, "mechanics.commit1")?.status, "skipped");
      assertEquals(prompts.length, 3);
      assert(prompts[1].includes("Thesis: Drafts are raw material."));
      assert(prompts[2].includes("selectedText: brave"));
      assert(prompts[2].includes("line: 1"));
    }),
  );

  it.effect(
    "resumeReviewRun -- a repair round shows the rejected mark and places its correction",
    () =>
      Effect.gen(function* () {
        const repaired =
          '{"marks":[{"selectedText":"hello","comment":"found it","label":"grammar"}]}';
        const { model, prompts } = createFakeModel([
          { text: GHOST },
          { text: repaired },
          { text: SUMMARY },
        ]);

        const run = yield* review(marksPass(true), "hello world").pipe(Effect.provide(model));

        assertEquals(run.status, "completed");
        const trace = yield* traceOf(run.id);
        assertEquals(commitSizes(trace, "mechanics.commit", "mechanics.commit1"), [
          [0, 1],
          [1, 0],
        ]);
        assert(prompts[1].startsWith("Repair these."));
        assert(prompts[1].includes("selectedText: ghost span"));
        const marks = yield* marksOf(run.id);
        assertEquals(
          marks.map(({ selectedText }) => selectedText),
          ["hello"],
        );
      }),
  );

  it.effect("resumeReviewRun -- a step without a repair prompt keeps its rejections", () =>
    Effect.gen(function* () {
      const { model } = createFakeModel([{ text: GHOST }, { text: SUMMARY }]);

      const run = yield* review(marksPass(false), "hello world").pipe(Effect.provide(model));

      assertEquals(run.status, "completed");
      const trace = yield* traceOf(run.id);
      assertEquals(Object.keys(byNode(trace)), [
        "essay",
        "mechanics.call",
        "mechanics.commit",
        "mechanics",
        "summary",
      ]);
      assertEquals(commitSizes(trace, "mechanics.commit"), [[0, 1]]);
      assertEquals(yield* marksOf(run.id), []);
    }),
  );

  it.effect("resumeReviewRun -- a pass without a result step completes with no result", () =>
    Effect.gen(function* () {
      const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);
      const { result: _, ...withoutResult } = SHORT;

      const run = yield* review(withoutResult, "hello world").pipe(Effect.provide(model));

      assertEquals(run.status, "completed");
      assertEquals(run.result, Option.none());
    }),
  );

  it.effect("resumeReviewRun -- renders the brief of the pinned version", () =>
    Effect.gen(function* () {
      const { model, prompts } = createFakeModel([{ text: SUMMARY }]);
      const files = yield* Files;
      yield* Effect.orDie(files.createAt("essay.md", "hello world"));
      const { file, version } = yield* Effect.orDie(
        files.writeAt("essay.md", "hello world", { stage: "rough draft" }),
      );
      const created = yield* ReviewRuns.use((runs) =>
        runs.createRun({
          fileId: file.id,
          versionId: version.id,
          reviewPassId: "essay-review",
          compiled: BRIEFED,
        }),
      );

      const run = yield* resume(created.id).pipe(Effect.provide(model));

      assertEquals(run.status, "completed");
      assert(prompts[0].startsWith("stage: rough draft\n\n"), prompts[0]);
    }),
  );

  it.effect("resumeReviewRun -- renders the files attached to the run, in order", () =>
    Effect.gen(function* () {
      const { model, prompts } = createFakeModel([{ text: SUMMARY }]);
      const files = yield* Files;
      const essay = yield* Effect.orDie(files.createAt("essay.md", "hello world"));
      const rubric = yield* Effect.orDie(files.createAt("rubric.md", "Be specific."));
      const style = yield* Effect.orDie(files.createAt("style.md", "Short sentences."));
      const versions = [rubric, style].map(({ file, version }) => ({
        fileId: file.id,
        versionId: version.id,
      }));
      const created = yield* ReviewRuns.use((runs) =>
        runs.createRun({
          fileId: essay.file.id,
          versionId: essay.version.id,
          reviewPassId: "judge",
          compiled: compilePass(ATTACHED, { attachments: { versions } }),
        }),
      );

      const run = yield* resume(created.id).pipe(Effect.provide(model));

      assertEquals(run.status, "completed");
      const listed =
        "- path: rubric.md\n  content: Be specific.\n- path: style.md\n  content: Short sentences.\n";
      assert(prompts[0].startsWith(listed), prompts[0]);
    }),
  );

  it.effect("resumeReviewRun -- an attachment that does not exist fails the run", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const essay = yield* Effect.orDie(files.createAt("essay.md", "hello world"));
      const versions = [{ fileId: "no-such-file", versionId: "no-such-version" }];
      const created = yield* ReviewRuns.use((runs) =>
        runs.createRun({
          fileId: essay.file.id,
          versionId: essay.version.id,
          reviewPassId: "judge",
          compiled: compilePass(ATTACHED, { attachments: { versions } }),
        }),
      );

      const run = yield* resume(created.id).pipe(Effect.provide(createFakeModel([]).model));

      assertEquals(run.status, "failed");
      assertEquals(Option.getOrUndefined(run.error), "file no-such-file does not exist");
    }),
  );

  it.effect("resumeReviewRun -- renders the reviews given to the run, marks in text order", () =>
    Effect.gen(function* () {
      const backwards =
        '{"marks":[{"selectedText":"world","comment":"Vague.","label":"grammar"},' +
        '{"selectedText":"brave","comment":"Good.","label":"grammar"}]}';
      const reviewed = yield* review(FULL, "hello brave\nnew world").pipe(
        Effect.provide(
          createFakeModel([{ text: TEXT }, { text: backwards }, { text: SUMMARY }]).model,
        ),
      );
      const { model, prompts } = createFakeModel([{ text: SUMMARY }]);
      const created = yield* ReviewRuns.use((runs) =>
        runs.createRun({
          fileId: reviewed.fileId,
          versionId: reviewed.versionId,
          reviewPassId: "judge",
          compiled: compilePass(READS_REVIEWS, { reviews: { runs: [reviewed.id] } }),
        }),
      );

      const run = yield* resume(created.id).pipe(Effect.provide(model));

      assertEquals(run.status, "completed");
      const listed = [
        "- result:",
        "    summary: Solid draft.",
        "  marks:",
        "    - selectedText: brave",
        "      comment: Good.",
        "      label: grammar",
        "      line: 1",
        "    - selectedText: world",
        "      comment: Vague.",
        "      label: grammar",
        "      line: 2",
        "",
      ].join("\n");
      assert(prompts[0].startsWith(listed), prompts[0]);
    }),
  );

  it.effect("resumeReviewRun -- a review that has not completed fails the run", () =>
    Effect.gen(function* () {
      const running = yield* createRun(FULL, "hello world");
      const other = yield* Effect.orDie(
        Files.use((files) => files.createAt("other.md", "hello world")),
      );
      const created = yield* ReviewRuns.use((runs) =>
        runs.createRun({
          fileId: other.file.id,
          versionId: other.version.id,
          reviewPassId: "judge",
          compiled: compilePass(READS_REVIEWS, { reviews: { runs: [running.id] } }),
        }),
      );

      const run = yield* resume(created.id).pipe(Effect.provide(createFakeModel([]).model));

      assertEquals(run.status, "failed");
      assertEquals(Option.getOrUndefined(run.error), `Run ${running.id} is running, not completed`);
    }),
  );

  it.effect("resumeReviewRun -- resuming a run that does not exist is an error", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(resume("no-such-run")).pipe(
        Effect.provide(createFakeModel([]).model),
      );

      assertInstanceOf(error, ReviewRunMissingError);
      assertEquals(error.message, "No run no-such-run");
    }),
  );

  it.effect("resumeReviewRun -- a resumed run skips completed nodes and shows each once", () =>
    Effect.gen(function* () {
      // First attempt: analyze succeeds, then the marks call fails on bad JSON.
      const first = createFakeModel([{ text: TEXT }, { text: "not json" }]);

      const run = yield* review(FULL, "hello brave world").pipe(Effect.provide(first.model));

      assertEquals(run.status, "failed");
      assertEquals(nodeEnd(yield* traceOf(run.id), "analyze")?.status, "completed");
      yield* unsettle(run.id);

      // Second attempt: the stored trace supplies the output of analyze, so it runs only what
      // failed.
      const second = createFakeModel([{ text: BRAVE }, { text: SUMMARY }]);
      const resumed = yield* resume(run.id).pipe(Effect.provide(second.model));

      assertEquals(resumed.status, "completed");
      assertEquals(second.prompts.length, 2);
      assert(second.prompts[0].includes("Thesis: Drafts are raw material."));
      const analyzeEvents = byNode(yield* traceOf(run.id)).analyze;
      assertEquals(analyzeEvents.filter((type) => type === "node_start").length, 1);
      assertEquals(analyzeEvents.filter((type) => type === "node_end").length, 1);
      const marks = yield* marksOf(run.id);
      assertEquals(
        marks.map(({ selectedText }) => selectedText),
        ["brave"],
      );
    }),
  );

  it.effect("resumeReviewRun -- a run stopped while placing marks places each once", () =>
    Effect.gen(function* () {
      const first = createFakeModel([{ text: BRAVE }, { text: SUMMARY }]);
      const run = yield* review(marksPass(false), "hello brave world").pipe(
        Effect.provide(first.model),
      );
      const placed = yield* marksOf(run.id);

      // as if the driver had stopped after storing the marks, before recording them in the trace
      yield* unsettle(run.id);
      const commit = (yield* traceOf(run.id)).find((event) => event.nodeId === "mechanics.commit");
      yield* SqlClient.use(
        (sql) => sql`DELETE FROM review_trace_events
          WHERE runId = ${run.id} AND seq >= ${commit?.seq ?? 0}`,
      );

      const second = createFakeModel([{ text: SUMMARY }]);
      const resumed = yield* resume(run.id).pipe(Effect.provide(second.model));

      assertEquals(resumed.status, "completed");
      assertEquals(placed.length, 1);
      assertEquals(yield* marksOf(run.id), placed);
    }),
  );

  it.effect("resumeReviewRun -- a node error fails the run and blocks its dependents", () =>
    Effect.gen(function* () {
      const { model } = createFakeModel([{ text: "not json" }]);

      const run = yield* review(FULL, "hello world").pipe(Effect.provide(model));

      assertEquals(run.status, "failed");
      assertEquals(
        run.error,
        Option.some("the model gave no valid reply, even when asked to correct it"),
      );
      const trace = yield* traceOf(run.id);
      const grouped = byNode(trace);
      // Both replies are invalid, so there are two calls, each followed by an `invalid_reply` event
      // with the reason.
      assertEquals(grouped.analyze, [
        "node_start",
        "prompt",
        "model_call",
        "invalid_reply",
        "prompt",
        "model_call",
        "invalid_reply",
        "node_end",
      ]);
      assertEquals(nodeEnd(trace, "analyze")?.status, "failed");
      for (const nodeId of [
        "mechanics.call",
        "mechanics.commit",
        "mechanics.repair1",
        "mechanics.commit1",
        "mechanics",
        "synthesize",
      ]) {
        const blocked = nodeEnd(trace, nodeId);
        assert(blocked?.status === "blocked", nodeId);
        assert(blocked.reason.includes('dependency "analyze" failed'), nodeId);
        assertEquals(grouped[nodeId], ["node_end"]);
      }
    }),
  );

  it.effect("resumeReviewRun -- a failed run says why the model failed, once for all steps", () =>
    Effect.gen(function* () {
      const { model } = createFakeModel([providerError("limit reached", { retryable: false })]);

      const run = yield* review(INDEPENDENT, "hello brave world").pipe(Effect.provide(model));

      assertEquals(run.status, "failed");
      assertEquals(run.error, Option.some("the model call failed: limit reached"));
    }),
  );

  it.effect("resumeReviewRun -- heartbeats the lease while running, then releases it", () =>
    Effect.gen(function* () {
      const count = { renewed: 0, refused: 0 };
      const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);

      const run = yield* review(SHORT, "hello brave world").pipe(
        Effect.provide(model),
        Effect.provideServiceEffect(ReviewRuns, countingHeartbeats(count)),
      );

      assertEquals(run.status, "completed");
      // A refused heartbeat would have come after the release of the lease.
      assertEquals(count, { renewed: 1, refused: 0 });
      const row = yield* ReviewRuns.use((runs) => runs.getRun(run.id));
      assertEquals(row.leaseOwner, Option.none());
      assertEquals(row.heartbeatAt, Option.none());
    }),
  );

  it.effect("resumeReviewRun -- a failed heartbeat is reported, and the run goes on", () =>
    Effect.gen(function* () {
      const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);
      const { reports, layer: layerReports } = collectReports();

      const run = yield* review(SHORT, "hello brave world").pipe(
        Effect.provide([model, layerReports]),
        Effect.provideServiceEffect(
          ReviewRuns,
          Effect.map(ReviewRuns, (runs) =>
            ReviewRuns.of({
              ...runs,
              heartbeatRun: () => Effect.die(new Error("no database")),
            }),
          ),
        ),
      );

      assertEquals(run.status, "completed");
      assertEquals(
        reports.map(([message]) => message),
        ["no database"],
      );
    }),
  );

  it.effect("resumeReviewRun -- an observer sees the trace and the settled run", () =>
    Effect.gen(function* () {
      const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);
      const traced: number[] = [];
      const settled: ReviewRun[] = [];
      const { id } = yield* createRun(SHORT, "hello brave world");

      const run = yield* resumeReviewRun(id, {
        onTrace: (event) => Effect.sync(() => void traced.push(event.seq)),
        onSettled: (done) => Effect.sync(() => void settled.push(done)),
      }).pipe(Effect.provide(model));

      assertEquals(run.status, "completed");
      assert(traced.length > 0);
      assertEquals(
        settled.map((done) => [done.id, done.status]),
        [[run.id, "completed"]],
      );
    }),
  );

  it.effect("resumeReviewRun -- refuses to resume a run another driver holds", () =>
    Effect.gen(function* () {
      const { id } = yield* createRun(SHORT, "hello world");
      yield* claimElsewhere(id);

      const error = yield* Effect.flip(resume(id)).pipe(Effect.provide(createFakeModel([]).model));

      assertInstanceOf(error, ReviewLeaseTakenError);
      assertEquals(error.message, `Run ${id} is claimed by another driver`);
    }),
  );

  it.effect("resumeReviewRun -- resumes a run whose lease went stale", () =>
    Effect.gen(function* () {
      const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);
      const { id } = yield* createRun(SHORT, "hello brave world");
      yield* claimElsewhere(id);
      yield* TestClock.adjust(Duration.millis(DEFAULT_REVIEW_PACING.staleMs + 1));

      const resumed = yield* resume(id).pipe(Effect.provide(model));

      assertEquals(resumed.status, "completed");
    }),
  );
});
