import {
  type CompiledPass,
  NOTHING_TO_RUN,
  Files,
  ReviewRuns,
  TraceEvents,
  wakeStaleRuns,
  WorkspaceId,
  Workspaces,
} from "@essayist/core";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { Effect } from "effect";
import { beforeEach, expect, test, vi } from "vitest";

import { env as makeEnv } from "#/env.ts";
import { runtime } from "#/runtime.ts";

// Isolated test storage starts empty; vitest.do.config.ts reads the migrations into a binding.
beforeEach(async () => {
  const { TEST_MIGRATIONS } = env as unknown as { TEST_MIGRATIONS: D1Migration[] };
  await applyD1Migrations(env.DB, TEST_MIGRATIONS);
});

/** A workspace with a file, and a running review of `compiled`, with nothing to run by default. */
const startRun = (path: string, compiled: CompiledPass = NOTHING_TO_RUN) =>
  runtime(makeEnv(env)).runPromise(
    Effect.gen(function* () {
      const workspaces = yield* Workspaces;
      const owner = yield* Effect.orDie(workspaces.createUser({ email: `${path}@example.com` }));
      const workspace = yield* workspaces.createWorkspace("Smoke", owner.id);
      const run = yield* Effect.gen(function* () {
        const { file, version } = yield* Effect.orDie(
          Files.use((files) => files.createAt(path, "text")),
        );
        return yield* Effect.orDie(
          ReviewRuns.use((runs) =>
            runs.createRun({
              fileId: file.id,
              versionId: version.id,
              reviewPassId: "none",
              compiled,
            }),
          ),
        );
      }).pipe(Effect.provideService(WorkspaceId, { wsId: workspace.id }));
      return { wsId: workspace.id, run };
    }),
  );

const inWorkspace = <A, E>(
  wsId: string,
  program: Effect.Effect<A, E, ReviewRuns | TraceEvents | WorkspaceId>,
) => runtime(makeEnv(env)).runPromise(Effect.provideService(program, WorkspaceId, { wsId }));

test("the D1 binding and the driver namespace are reachable", () => {
  expect(env.DB).toBeDefined();
  expect(exports.ReviewRunDriver).toBeDefined();
});

test("the driver DO answers an alarm probe", async () => {
  const driver = exports.ReviewRunDriver.getByName("smoke");
  expect(await driver.alarmAt()).toBeNull();
});

test("a woken run settles and clears its alarm", async () => {
  const driver = exports.ReviewRunDriver.getByName("missing");
  await driver.wake({ runId: "missing", wsId: "smoke-ws" });
  await vi.waitFor(
    async () => {
      expect(await driver.alarmAt()).toBeNull();
    },
    { timeout: 5_000 },
  );
});

test("a woken run completes and clears its alarm", async () => {
  const { wsId, run } = await startRun("driver-smoke.md");

  const driver = exports.ReviewRunDriver.getByName(run.id);
  await driver.wake({ runId: run.id, wsId });
  await vi.waitFor(
    async () => {
      expect(await driver.alarmAt()).toBeNull();
    },
    { timeout: 5_000 },
  );

  const stored = await inWorkspace(
    wsId,
    ReviewRuns.use((runs) => runs.getRun(run.id)),
  );
  expect(stored.status).toBe("completed");
});

test("wakeStaleRuns resumes a run without a driver", async () => {
  const e = makeEnv(env);
  const { wsId, run } = await startRun("stale-smoke.md");

  const driver = exports.ReviewRunDriver.getByName(run.id);
  expect(await driver.alarmAt()).toBeNull();

  await runtime(e).runPromise(wakeStaleRuns);

  await vi.waitFor(
    async () => {
      const stored = await inWorkspace(
        wsId,
        ReviewRuns.use((runs) => runs.getRun(run.id)),
      );
      expect(stored.status).toBe("completed");
    },
    { timeout: 5_000 },
  );
});

test("a stream sends the progress and stays open while the run runs", async () => {
  const { wsId, run } = await startRun("stream-smoke.md");

  const driver = exports.ReviewRunDriver.getByName(run.id);
  const reader = (await driver.stream({ wsId, runId: run.id })).getReader();
  const frames = await readFrames(reader, 1);
  expect(frames).toContain("event: progress");
  expect(frames).not.toContain("event: done");
  await reader.cancel();
});

test("an open stream gets the done frame when its run settles", async () => {
  const { wsId, run } = await startRun("live-smoke.md");

  const driver = exports.ReviewRunDriver.getByName(run.id);
  const reader = (await driver.stream({ wsId, runId: run.id })).getReader();
  expect(await readFrames(reader, 1)).toContain("event: progress");

  await driver.wake({ runId: run.id, wsId });
  const rest = await readRest(reader);
  expect(rest).toContain("event: done");
  expect(rest).toContain('"status":"completed"');
});

test("a stream ends with a done frame once the run settles", async () => {
  const { wsId, run } = await startRun("settle-smoke.md");
  await inWorkspace(
    wsId,
    ReviewRuns.use((runs) =>
      runs.completeRun(run.id, { type: "summary", data: { summary: "All good." } }),
    ),
  );

  const driver = exports.ReviewRunDriver.getByName(run.id);
  const reader = (await driver.stream({ wsId, runId: run.id })).getReader();
  const frames = await readFrames(reader, 2);
  expect(frames).toContain("event: progress");
  expect(frames).toContain("event: done");
  expect(frames).toContain('"status":"completed"');
  expect(frames).toContain("All good.");
  const end = await reader.read();
  expect(end.done).toBe(true);
});

test("a stream that fails to attach ends without a frame", async () => {
  const { wsId, run } = await startRun("unreadable.md");
  await env.DB.prepare("UPDATE review_runs SET compiled = '{}' WHERE id = ?").bind(run.id).run();

  const driver = exports.ReviewRunDriver.getByName(run.id);
  const stream = await driver.stream({ wsId, runId: run.id });
  expect(await new Response(stream).text()).toBe("");
});

test("a stream sends a snapshot of the stored trace and none of its text", async () => {
  const commit = "mechanics.commit";
  const { wsId, run } = await startRun("progress-smoke.md", {
    graph: { nodes: [{ id: commit, kind: "marks.commit", dependsOn: [], config: {} }] },
    plan: new Map([["mechanics", ["mechanics.call", commit, "mechanics"]]]),
  });
  await inWorkspace(
    wsId,
    Effect.gen(function* () {
      const traces = yield* TraceEvents;
      yield* traces.append(run.id, {
        seq: 1,
        at: 1,
        type: "custom",
        nodeId: "mechanics.call",
        event: { type: "reasoning", text: "thinking out loud" },
      });
      yield* traces.append(run.id, {
        seq: 2,
        at: 2,
        type: "node_end",
        nodeId: commit,
        run: {
          nodeId: commit,
          status: "completed",
          startedAt: 1,
          completedAt: 2,
          artifacts: [
            {
              type: "marks",
              data: [
                { selectedText: "a", comment: "c", label: "grammar", line: 1 },
                { selectedText: "b", comment: "c", label: "grammar", line: 1 },
              ],
              producedBy: commit,
            },
            {
              type: "marks.rejected",
              data: [
                {
                  selectedText: "x",
                  comment: "c",
                  label: "grammar",
                  reason: "selected text not found",
                },
              ],
              producedBy: commit,
            },
          ],
        },
      });
    }),
  );

  const driver = exports.ReviewRunDriver.getByName(run.id);
  const reader = (await driver.stream({ wsId, runId: run.id })).getReader();
  const frames = await readFrames(reader, 1);
  expect(frames).not.toContain("thinking out loud");
  expect(frames).toContain("event: progress");
  expect(frames).toContain('"steps":[{"id":"mechanics","state":"running"}]');
  expect(frames).toContain('"marksPlaced":2');
  await reader.cancel();
});

/** Reads until the stream has delivered enough frames to cover the asked count. */
async function readFrames(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  counts: number,
): Promise<string> {
  const decoder = new TextDecoder();
  const seen: string[] = [];
  while (counts > 0) {
    const { value, done } = await reader.read();
    if (done) throw new Error("the stream closed early");
    const text = decoder.decode(value ?? new Uint8Array());
    seen.push(text);
    counts -= text.split("event: ").length - 1;
  }
  return seen.join("");
}

/** The text of the stream from where `reader` is, up to the end. */
async function readRest(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    text += decoder.decode(read.value);
  }
  return text;
}
