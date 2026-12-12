import { layer } from "@effect/vitest";
import { assertEquals } from "@std/assert";
import { Effect } from "effect";

import { inOtherWorkspace, layerTestWorkspace, reviewedFile } from "#/reviews/testing.ts";

import { TraceEvents } from "./service.ts";
import type { TraceEvent } from "./types.ts";

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("TraceEvents -- an unknown run reads as an empty trace", () =>
    Effect.gen(function* () {
      const traces = yield* TraceEvents;
      assertEquals(yield* traces.get("ghost"), []);
    }),
  );

  it.effect("TraceEvents -- get orders by seq", () =>
    Effect.gen(function* () {
      const traces = yield* TraceEvents;
      const { run } = yield* reviewedFile();
      for (const seq of [999999, 1000000, 8]) {
        yield* traces.append(run.id, {
          seq,
          at: seq,
          type: "node_start",
          nodeId: `n${seq}`,
        });
      }

      const trace = yield* traces.get(run.id);

      assertEquals(
        trace?.map((event) => event.seq),
        [8, 999999, 1000000],
      );
    }),
  );

  it.effect("TraceEvents -- get reads the events past a seq", () =>
    Effect.gen(function* () {
      const traces = yield* TraceEvents;
      const { run } = yield* reviewedFile();
      for (const seq of [1, 2, 3, 4]) {
        yield* traces.append(run.id, {
          seq,
          at: seq,
          type: "node_start",
          nodeId: `n${seq}`,
        });
      }

      const since2 = yield* traces.get(run.id, 2);
      assertEquals(
        since2.map((event) => event.seq),
        [3, 4],
      );

      const since4 = yield* traces.get(run.id, 4);
      assertEquals(since4, []);

      assertEquals(yield* traces.get("ghost", 0), []);
    }),
  );

  it.effect("TraceEvents -- traces are workspace-scoped", () =>
    Effect.gen(function* () {
      const traces = yield* TraceEvents;
      const { run } = yield* reviewedFile();
      const event: TraceEvent = {
        seq: 0,
        at: 1,
        type: "node_start",
        nodeId: "analyze",
      };

      yield* traces.append(run.id, event);

      const same = yield* traces.get(run.id);
      assertEquals(same?.length, 1);
      // another workspace reads an empty trace, not an absent one
      assertEquals(yield* inOtherWorkspace(traces.get(run.id)), []);
    }),
  );

  it.effect("TraceEvents -- an oversized event comes back whole", () =>
    Effect.gen(function* () {
      const traces = yield* TraceEvents;
      const { run } = yield* reviewedFile();
      const output = { text: "x".repeat(200_000) };
      const event: TraceEvent = {
        seq: 0,
        at: 1,
        type: "custom",
        nodeId: "analyze",
        event: { type: "output", output },
      };

      yield* traces.append(run.id, event);

      const [entry] = (yield* traces.get(run.id)) ?? [];
      if (entry?.type !== "custom" || entry.event.type !== "output") {
        throw new Error("expected a custom output event");
      }
      assertEquals(entry.event.output, output);
    }),
  );

  it.effect("TraceEvents -- escape-heavy content comes back whole", () =>
    Effect.gen(function* () {
      const traces = yield* TraceEvents;
      const { run } = yield* reviewedFile();
      const text = '\n"'.repeat(70_000);
      const event: TraceEvent = {
        seq: 0,
        at: 1,
        type: "custom",
        nodeId: "analyze",
        event: { type: "prompt", system: "", prompt: text },
      };

      yield* traces.append(run.id, event);

      const [entry] = (yield* traces.get(run.id)) ?? [];
      if (entry?.type !== "custom" || entry.event.type !== "prompt") {
        throw new Error("expected a custom prompt event");
      }
      assertEquals(entry.event.prompt, text);
    }),
  );

  it.effect("TraceEvents -- appending the same seq again replaces the event", () =>
    Effect.gen(function* () {
      const traces = yield* TraceEvents;
      const { run } = yield* reviewedFile();
      const mk = (nodeId: string): TraceEvent => ({
        seq: 4,
        at: 1,
        type: "node_start",
        nodeId,
      });

      yield* traces.append(run.id, mk("first"));
      yield* traces.append(run.id, mk("second"));

      const trace = yield* traces.get(run.id);
      assertEquals(trace?.length, 1);
      assertEquals(trace?.[0], mk("second"));
    }),
  );
});
