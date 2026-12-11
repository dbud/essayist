import { layer } from "@effect/vitest";
import { assertEquals, assertInstanceOf } from "@std/assert";
import { Effect } from "effect";

import { Files } from "#/files/service.ts";

import { loadProgressFeed } from "./progress_feed.ts";
import { ReviewRunMissingError, ReviewRuns } from "./service.ts";
import { layerTestWorkspace } from "./testing.ts";
import { TraceEvents } from "./trace/service.ts";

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
          graph: { nodes: [] },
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
    type: "custom",
    nodeId: "mechanics.commit",
    event: {
      type: "commit",
      placed: [{ selectedText: "a", comment: "c", label: "grammar", markId: "m", line: 1 }],
      rejected: [],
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
        units: [
          { id: "analyze", state: "running" },
          { id: "mechanics", state: "pending" },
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
