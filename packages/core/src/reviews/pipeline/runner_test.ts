import type { DatabaseSync } from "node:sqlite";

import type * as D1Client from "@effect/sql-d1/D1Client";
import { assert, assertEquals, assertRejects } from "@std/assert";
import { type Context, Effect, Layer, Option, Result } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";
import { test } from "vitest";

import { type CoreServices, layerCoreD1 } from "#/d1/layer.ts";
import { Files } from "#/files/service.ts";
import type { NodeRun } from "#/flow/runner.ts";
import { Marks } from "#/marks/service.ts";
import { ModelProvider, ModelProviderError } from "#/model/provider.ts";
import { ModelClient } from "#/model/service.ts";
import { createFakeModel } from "#/model/testing.ts";
import { readPass } from "#/reviews/pass/check.ts";
import { compilePass } from "#/reviews/pass/compile.ts";
import { layerReviewRunsD1 } from "#/reviews/runs_d1.ts";
import { ReviewRunMissingError, ReviewRuns } from "#/reviews/service.ts";
import { openReviewDatabase } from "#/reviews/testing.ts";
import { TraceEvents } from "#/reviews/trace/service.ts";
import type { TraceEvent } from "#/reviews/trace/types.ts";
import type { CompiledPass, ReviewRun } from "#/reviews/types.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { noopObserver } from "./observer/noop.ts";
import type { ReviewObserver } from "./observer/types.ts";
import { ReviewPacing } from "./pacing.ts";
import { ReviewLeaseTakenError, resumeReviewRun } from "./runner.ts";

/** Reads and compiles a pass, failing the test with its problems. */
function compiled(yaml: string): CompiledPass {
  const checked = readPass(yaml);
  if (Result.isFailure(checked)) throw new Error(checked.failure.message);
  return compilePass(checked.success);
}

/** A text step, a marks step with a repair round that reads it, and a summary of the marks. */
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

const TEXT = '{"text":"Drafts are raw material."}';
const SUMMARY = '{"summary":"Solid draft."}';
const BRAVE = '{"marks":[{"selectedText":"brave","comment":"Good.","label":"grammar"}]}';
const GHOST = '{"marks":[{"selectedText":"ghost span","comment":"not there","label":"grammar"}]}';

type Env = Layer.Layer<ModelClient | CoreServices>;

/** A database for a single test, with a file at its first version. */
interface Setup {
  db: DatabaseSync;
  d1: Layer.Layer<D1Client.D1Client | SqlClient>;
  env: Layer.Layer<CoreServices>;
  wsId: string;
  fileId: string;
  versionId: string;
}

async function setup(content: string): Promise<Setup> {
  const { db, d1, env, wsId } = await openReviewDatabase();
  const { file, version } = await Effect.runPromise(
    Files.use((files) => files.createAt("essay.md", content)).pipe(
      Effect.provideService(WorkspaceId, { wsId }),
      Effect.provide(env),
    ),
  );
  return { db, d1, env, wsId, fileId: file.id, versionId: version.id };
}

const PACING = { heartbeatMs: 50, staleMs: 500, retryMs: 500 };

const inWorkspace = <A, E>(
  { wsId }: Setup,
  env: Env,
  effect: Effect.Effect<A, E, ModelClient | CoreServices | ReviewPacing | WorkspaceId>,
): Promise<A> =>
  Effect.runPromise(
    effect.pipe(
      Effect.provideService(WorkspaceId, { wsId }),
      Effect.provideService(ReviewPacing, PACING),
      Effect.provide(env),
    ),
  );

/** Run a small program against the database of the test, with the review services passed in. */
function viaRuns<A>(
  fixture: Setup,
  env: Env,
  body: (deps: {
    runs: Context.Service.Shape<typeof ReviewRuns>;
    traces: Context.Service.Shape<typeof TraceEvents>;
    marks: Context.Service.Shape<typeof Marks>;
  }) => Effect.Effect<A, unknown, WorkspaceId>,
): Promise<A> {
  return inWorkspace(
    fixture,
    env,
    Effect.gen(function* () {
      const runs = yield* ReviewRuns;
      const traces = yield* TraceEvents;
      const marks = yield* Marks;
      return yield* body({ runs, traces, marks });
    }),
  );
}

const createRun = (fixture: Setup, pass: CompiledPass) =>
  ReviewRuns.use((runs) =>
    runs.createRun({
      fileId: fixture.fileId,
      versionId: fixture.versionId,
      reviewPassId: "pass",
      compiled: pass,
    }),
  );

/** Create the run as production does, then drive it with resumeReviewRun. */
const startRun = (fixture: Setup, env: Env, pass: CompiledPass): Promise<ReviewRun> =>
  inWorkspace(
    fixture,
    env,
    Effect.gen(function* () {
      const run = yield* createRun(fixture, pass);
      return yield* resumeReviewRun(run.id, noopObserver);
    }),
  );

const resumeRun = (fixture: Setup, env: Env, runId: string): Promise<ReviewRun> =>
  inWorkspace(fixture, env, resumeReviewRun(runId, noopObserver));

/** Per-node event type sequences; cross-node order varies with the
 * scheduler, per-node order is fixed. Custom events carry the host event's type. */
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

function commitEvents(trace: TraceEvent[]) {
  return trace.flatMap((event) =>
    event.type === "custom" && event.event.type === "commit" ? [event.event] : [],
  );
}

const traceOf = (fixture: Setup, env: Env, runId: string) =>
  viaRuns(fixture, env, (deps) => deps.traces.get(runId));

const marksOf = (fixture: Setup, env: Env, runId: string) =>
  viaRuns(fixture, env, (deps) => deps.marks.ofRun(runId));

test("resumeReviewRun -- completes a pass with marks, a result, and a per-node trace", async () => {
  const fixture = await setup("hello brave world");
  const { model, prompts } = createFakeModel([
    { text: TEXT, reasoning: "reading closely" },
    { text: BRAVE },
    { text: SUMMARY },
  ]);
  const env = Layer.merge(fixture.env, model);

  const run = await startRun(fixture, env, FULL);

  assertEquals(run.status, "completed");
  assertEquals(run.result, Option.some({ type: "summary", data: { summary: "Solid draft." } }));
  const marks = await marksOf(fixture, env, run.id);
  assertEquals(
    marks.map(({ selectedText, runId }) => [selectedText, runId]),
    [["brave", run.id]],
  );

  const trace = await traceOf(fixture, env, run.id);
  assertEquals(byNode(trace), {
    essay: ["node_start", "node_end"],
    analyze: ["node_start", "prompt", "model_call", "reasoning", "output", "node_end"],
    "mechanics.call": ["node_start", "prompt", "model_call", "output", "node_end"],
    "mechanics.commit": ["node_start", "commit", "node_end"],
    "mechanics.repair1": ["node_start", "node_end"],
    "mechanics.commit1": ["node_start", "node_end"],
    mechanics: ["node_start", "node_end"],
    synthesize: ["node_start", "prompt", "model_call", "output", "node_end"],
  });
  assertEquals(nodeEnd(trace, "mechanics.repair1")?.status, "skipped");
  assertEquals(nodeEnd(trace, "mechanics.commit1")?.status, "skipped");
  assertEquals(prompts.length, 3);
  assert(prompts[1].includes("Thesis: Drafts are raw material."));
  assert(prompts[2].includes("selectedText: brave"));
  assert(!prompts[2].includes("markId"));
  assert(!prompts[2].includes("line: 1"));
  assertEquals(commitEvents(trace)[0].placed[0].markId, marks[0].id);
});

test("resumeReviewRun -- a repair round shows the rejected mark and places its correction", async () => {
  const fixture = await setup("hello world");
  const repaired = '{"marks":[{"selectedText":"hello","comment":"found it","label":"grammar"}]}';
  const { model, prompts } = createFakeModel([
    { text: GHOST },
    { text: repaired },
    { text: SUMMARY },
  ]);
  const env = Layer.merge(fixture.env, model);

  const run = await startRun(fixture, env, marksPass(true));

  assertEquals(run.status, "completed");
  const commits = commitEvents(await traceOf(fixture, env, run.id));
  assertEquals(
    commits.map(({ placed, rejected }) => [placed.length, rejected.length]),
    [
      [0, 1],
      [1, 0],
    ],
  );
  assert(prompts[1].startsWith("Repair these."));
  assert(prompts[1].includes("selectedText: ghost span"));
  const marks = await marksOf(fixture, env, run.id);
  assertEquals(
    marks.map(({ selectedText }) => selectedText),
    ["hello"],
  );
});

test("resumeReviewRun -- a step without a repair prompt keeps its rejections", async () => {
  const fixture = await setup("hello world");
  const { model } = createFakeModel([{ text: GHOST }, { text: SUMMARY }]);
  const env = Layer.merge(fixture.env, model);

  const run = await startRun(fixture, env, marksPass(false));

  assertEquals(run.status, "completed");
  const trace = await traceOf(fixture, env, run.id);
  assertEquals(Object.keys(byNode(trace)), [
    "essay",
    "mechanics.call",
    "mechanics.commit",
    "mechanics",
    "summary",
  ]);
  assertEquals(
    commitEvents(trace).map(({ placed, rejected }) => [placed.length, rejected.length]),
    [[0, 1]],
  );
  assertEquals(await marksOf(fixture, env, run.id), []);
});

test("resumeReviewRun -- a pass without a result step completes with no result", async () => {
  const fixture = await setup("hello world");
  const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);
  const env = Layer.merge(fixture.env, model);
  const { result: _, ...withoutResult } = SHORT;

  const run = await startRun(fixture, env, withoutResult);

  assertEquals(run.status, "completed");
  assertEquals(run.result, Option.none());
});

test("resumeReviewRun -- resuming a run that does not exist is an error", async () => {
  const fixture = await setup("hello world");
  const env = Layer.merge(fixture.env, createFakeModel([]).model);

  await assertRejects(
    () => resumeRun(fixture, env, "no-such-run"),
    ReviewRunMissingError,
    "No run no-such-run",
  );
});

test("resumeReviewRun -- a resumed run skips completed nodes and shows each once", async () => {
  const fixture = await setup("hello brave world");
  // First attempt: analyze succeeds, then the marks call fails on bad JSON.
  const first = createFakeModel([{ text: TEXT }, { text: "not json" }]);
  const env = Layer.merge(fixture.env, first.model);

  const run = await startRun(fixture, env, FULL);

  assertEquals(run.status, "failed");
  assertEquals(nodeEnd(await traceOf(fixture, env, run.id), "analyze")?.status, "completed");
  // as if the first driver had stopped before settling the run, which stays running
  fixture.db
    .prepare(
      "UPDATE review_runs SET status = 'running', completedAt = NULL, error = NULL WHERE id = ?",
    )
    .run(run.id);

  // Second attempt: the stored trace supplies the output of analyze, so it runs only what failed.
  const second = createFakeModel([{ text: BRAVE }, { text: SUMMARY }]);
  const resumeEnv = Layer.merge(fixture.env, second.model);
  const resumed = await resumeRun(fixture, resumeEnv, run.id);

  assertEquals(resumed.status, "completed");
  assertEquals(second.prompts.length, 2);
  assert(second.prompts[0].includes("Thesis: Drafts are raw material."));
  const analyzeEvents = byNode(await traceOf(fixture, env, run.id)).analyze;
  assertEquals(analyzeEvents.filter((type) => type === "node_start").length, 1);
  assertEquals(analyzeEvents.filter((type) => type === "node_end").length, 1);
  const marks = await marksOf(fixture, env, run.id);
  assertEquals(
    marks.map(({ selectedText }) => selectedText),
    ["brave"],
  );
});

test("resumeReviewRun -- a run stopped while placing marks places each once", async () => {
  const fixture = await setup("hello brave world");
  const first = createFakeModel([{ text: BRAVE }, { text: SUMMARY }]);
  const env = Layer.merge(fixture.env, first.model);
  const run = await startRun(fixture, env, marksPass(false));
  const placed = await marksOf(fixture, env, run.id);

  // as if the driver had stopped after storing the marks, before recording them in the trace
  fixture.db
    .prepare(
      "UPDATE review_runs SET status = 'running', completedAt = NULL, result = NULL WHERE id = ?",
    )
    .run(run.id);
  const trace = await traceOf(fixture, env, run.id);
  const commit = trace.find((event) => event.nodeId === "mechanics.commit");
  fixture.db
    .prepare("DELETE FROM review_trace_events WHERE runId = ? AND seq >= ?")
    .run(run.id, commit?.seq ?? 0);

  const second = createFakeModel([{ text: SUMMARY }]);
  const resumeEnv = Layer.merge(fixture.env, second.model);
  const resumed = await resumeRun(fixture, resumeEnv, run.id);

  assertEquals(resumed.status, "completed");
  assertEquals(placed.length, 1);
  assertEquals(await marksOf(fixture, env, run.id), placed);
});

test("resumeReviewRun -- a node error fails the run and blocks its dependents", async () => {
  const fixture = await setup("hello world");
  const { model } = createFakeModel([{ text: "not json" }]);
  const env = Layer.merge(fixture.env, model);

  const run = await startRun(fixture, env, FULL);

  assertEquals(run.status, "failed");
  assert(Option.getOrUndefined(run.error)?.includes("not valid JSON"));
  const trace = await traceOf(fixture, env, run.id);
  const grouped = byNode(trace);
  // The prompt is recorded before each call, the repair says why the first reply was rejected, and
  // the re-ask that also failed leaves two model_call events with a repair between them.
  assertEquals(grouped.analyze, [
    "node_start",
    "prompt",
    "model_call",
    "repair",
    "prompt",
    "model_call",
    "repair",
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
});

test("resumeReviewRun -- a failed run says why the model failed, once for all steps", async () => {
  const fixture = await setup("hello brave world");
  const provider = Layer.succeed(ModelProvider, {
    complete: () =>
      Effect.fail(new ModelProviderError({ cause: "limit reached", retryable: false })),
  });
  const env = Layer.merge(fixture.env, Layer.provide(ModelClient.layer, provider));
  const twoSteps = compiled(`
name: Two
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

  const run = await startRun(fixture, env, twoSteps);

  assertEquals(run.status, "failed");
  assertEquals(run.error, Option.some("the model call failed: limit reached"));
});

test("resumeReviewRun -- heartbeats the lease while running, then releases it", async () => {
  const fixture = await setup("hello brave world");
  const count = { renewed: 0, refused: 0 };
  const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);
  const env = Layer.merge(countingReviews(fixture.d1, count), model);

  const run = await startRun(fixture, env, SHORT);

  assertEquals(run.status, "completed");
  assert(count.renewed >= 1);
  // A refused heartbeat would mean the finish raced the release.
  assertEquals(count.refused, 0);
  const row = await viaRuns(fixture, env, (deps) => deps.runs.getRun(run.id));
  assertEquals(row.leaseOwner, Option.none());
  assertEquals(row.heartbeatAt, Option.none());
});

test("resumeReviewRun -- an observer sees the trace and the settled run", async () => {
  const fixture = await setup("hello brave world");
  const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);
  const env = Layer.merge(fixture.env, model);
  const traced: number[] = [];
  const settled: ReviewRun[] = [];
  const observer: ReviewObserver = {
    onTrace: (event) => Effect.sync(() => void traced.push(event.seq)),
    onSettled: (run) => Effect.sync(() => void settled.push(run)),
  };

  const run = await inWorkspace(
    fixture,
    env,
    Effect.gen(function* () {
      const created = yield* createRun(fixture, SHORT);
      return yield* resumeReviewRun(created.id, observer);
    }),
  );

  assertEquals(run.status, "completed");
  assert(traced.length > 0);
  assertEquals(
    settled.map(({ id, status }) => [id, status]),
    [[run.id, "completed"]],
  );
});

test("resumeReviewRun -- refuses to resume a run another driver holds", async () => {
  const fixture = await setup("hello world");
  const env = Layer.merge(fixture.env, createFakeModel([]).model);
  const run = await inWorkspace(fixture, env, createRun(fixture, SHORT));
  await viaRuns(fixture, env, (deps) =>
    deps.runs.claimRun(run.id, { owner: "driver-x", staleMs: 60_000 }),
  );

  await assertRejects(
    () => resumeRun(fixture, env, run.id),
    ReviewLeaseTakenError,
    `Run ${run.id} is claimed by another driver`,
  );
});

test("resumeReviewRun -- resumes a run whose lease went stale", async () => {
  const fixture = await setup("hello brave world");
  const { model } = createFakeModel([{ text: TEXT }, { text: SUMMARY }]);
  const env = Layer.merge(fixture.env, model);
  const run = await inWorkspace(fixture, env, createRun(fixture, SHORT));
  // A dead owner, its heartbeat far in the past.
  fixture.db
    .prepare(
      `UPDATE review_runs SET leaseOwner = 'driver-dead', heartbeatAt = '2000-01-01T00:00:00.000Z'
        WHERE id = ?`,
    )
    .run(run.id);

  const resumed = await resumeRun(fixture, env, run.id);

  assertEquals(resumed.status, "completed");
});

/** The review services, counting the heartbeats of ReviewRuns. */
function countingReviews(
  d1: Layer.Layer<D1Client.D1Client | SqlClient>,
  count: { renewed: number; refused: number },
): Layer.Layer<CoreServices> {
  const heartbeats = Layer.effect(
    ReviewRuns,
    Effect.gen(function* () {
      const base = yield* ReviewRuns;
      return ReviewRuns.of({
        ...base,
        heartbeatRun: (id: string, owner: string) =>
          Effect.gen(function* () {
            const held = yield* base.heartbeatRun(id, owner);
            if (held) count.renewed += 1;
            else count.refused += 1;
            return held;
          }),
      });
    }),
  );
  return Layer.merge(layerCoreD1, Layer.provide(heartbeats, layerReviewRunsD1)).pipe(
    Layer.provide(d1),
  );
}
