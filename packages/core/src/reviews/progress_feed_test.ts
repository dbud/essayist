import { layer } from "@effect/vitest";
import { assertEquals, assertInstanceOf } from "@std/assert";
import { Effect } from "effect";

import { Files } from "#/files/service.ts";

import { loadProgressFeed } from "./progress_feed.ts";
import { ReviewRunMissingError, ReviewRuns } from "./service.ts";
import { layerTestWorkspace } from "./testing.ts";
import { TraceEvents } from "./trace/service.ts";

const node = (id: string, kind: string) => ({ id, kind, dependsOn: [], config: {} });

/** A running review of two steps, with a trace of the first starting and the second placing a
 * mark. */
const tracedRun = Effect.gen(function* () {
  const { file, version } = yield* Effect.orDie(
    Files.use((files) => files.createAt("essay.md", "hello world")),
  );
  const run = yield* Effect.orDie(
    ReviewRuns.use((runs) =>
      runs.createRun({
        fileId: file.id,
        versionId: version.id,
        reviewPassId: "pass",
        compiled: {
          graph: {
            nodes: [
              node("analyze", "call"),
              node("mechanics.call", "call"),
              node("mechanics.commit", "marks.commit"),
              node("mechanics", "forward"),
            ],
          },
          plan: new Map([
            ["analyze", ["analyze"]],
            ["mechanics", ["mechanics.call", "mechanics.commit", "mechanics"]],
          ]),
        },
      }),
    ),
  );
  const traces = yield* TraceEvents;
  yield* traces.append(run.id, { seq: 0, at: 0, type: "node_start", nodeId: "analyze" });
  yield* traces.append(run.id, {
    seq: 1,
    at: 1,
    type: "node_end",
    nodeId: "mechanics.commit",
    run: {
      nodeId: "mechanics.commit",
      status: "completed",
      startedAt: 0,
      completedAt: 1,
      artifacts: [
        {
          type: "marks",
          data: [{ selectedText: "a", comment: "c", label: "grammar", line: 1 }],
          producedBy: "mechanics.commit",
        },
        { type: "marks.rejected", data: [], producedBy: "mechanics.commit" },
      ],
    },
  });
  return run;
});

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("loadProgressFeed -- folds the stored trace over the steps of the compiled pass", () =>
    Effect.gen(function* () {
      const run = yield* tracedRun;

      const feed = yield* loadProgressFeed(run);

      assertEquals(feed.seq, 1);
      assertEquals(feed.progress, {
        steps: [
          { id: "analyze", state: "running" },
          { id: "mechanics", state: "running" },
        ],
        marksPlaced: 1,
      });
    }),
  );

  it.effect("loadProgressFeed -- fails for a missing run", () =>
    Effect.gen(function* () {
      assertInstanceOf(yield* Effect.flip(loadProgressFeed({ id: "nope" })), ReviewRunMissingError);
    }),
  );
});
