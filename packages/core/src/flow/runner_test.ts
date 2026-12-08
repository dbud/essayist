import { assert, assertEquals, assertRejects } from "@std/assert";
import { Effect, Schema } from "effect";
import { test } from "vitest";

import { type Artifact, artifactType } from "./artifact.ts";
import { forwardStep } from "./forward.ts";
import type { FlowGraph } from "./graph.ts";
import { type FlowEvent, type FlowRunOptions, type FlowRunResult, FlowRunner } from "./runner.ts";
import { skip, step } from "./step.ts";

interface Produced {
  readonly kind: "produced";
  readonly content: string;
}

const content = artifactType("content", Schema.String);
const token = artifactType("token", Schema.String);

const testStep = step<Produced>();
const Text = Schema.Struct({ text: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const steps = {
  source: testStep({
    config: Text,
    run: ({ text }, { artifact }) => Effect.all([artifact(content, text)]),
  }),
  produce: testStep({
    config: Token,
    run: ({ token: value }, { inputs, artifact, emit }) =>
      Effect.gen(function* () {
        yield* emit({ kind: "produced", content: yield* inputs.one(content) });
        return [yield* artifact(token, value)];
      }),
  }),
  boom: testStep({ config: Schema.Null, run: () => Effect.fail(new Error("boom")) }),
  sink: testStep({
    config: Schema.Null,
    run: (_, { inputs, artifact }) =>
      Effect.gen(function* () {
        const tokens = yield* inputs.of(token);
        return [yield* artifact(content, tokens.join(","))];
      }),
  }),
};

const runFlow = (
  flow: FlowRunner<Produced>,
  graph: FlowGraph,
  options?: FlowRunOptions,
): Promise<FlowRunResult> => Effect.runPromise(flow.run(graph, options));

test("FlowRunner -- emit returns undefined, so callers cannot leak a value", async () => {
  const emitted: unknown[] = [];
  const flow = new FlowRunner({
    steps: {
      ...steps,
      produce: testStep({
        config: Token,
        // Captures what emit resolves to, so a leaked value shows up.
        run: (_, { emit }) =>
          Effect.gen(function* () {
            emitted.push(yield* emit({ kind: "produced", content: "leaked" }));
            return [];
          }),
      }),
    },
  });

  await runFlow(flow, {
    nodes: [
      { id: "s", kind: "source", dependsOn: [], config: { text: "x" } },
      { id: "p", kind: "produce", dependsOn: ["s"], config: { token: "t" } },
    ],
  });

  assertEquals(emitted, [undefined]);
});

test("FlowRunner -- commits artifacts along a chain", async () => {
  const events: FlowEvent<Produced>[] = [];
  const flow = new FlowRunner({
    steps,
    onEvent: (event) => Effect.sync(() => events.push(event)),
  });

  const result = await runFlow(flow, {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
      { id: "b", kind: "produce", dependsOn: ["a"], config: { token: "tok" } },
    ],
  });

  assertEquals(result.status, "completed");
  assertEquals(
    result.nodeRuns.map((run) => run.nodeId),
    ["a", "b"],
  );
  assertEquals(result.artifacts, [
    { type: "content", data: "alpha", producedBy: "a" },
    { type: "token", data: "tok", producedBy: "b" },
  ]);
  assertEquals(
    events.map((event) => [event.type, event.nodeId]),
    [
      ["node_start", "a"],
      ["node_end", "a"],
      ["node_start", "b"],
      ["custom", "b"],
      ["node_end", "b"],
    ],
  );
});

test("FlowRunner -- inputs.from gives the inputs output by a dependency", async () => {
  let seen: readonly Artifact[] = [];
  const flow = new FlowRunner({
    steps: {
      ...steps,
      forward: forwardStep,
      sink: testStep({
        config: Schema.Null,
        run: (_, { inputs }) => {
          seen = inputs.from("f");
          return Effect.succeed([]);
        },
      }),
    },
  });

  const result = await runFlow(flow, {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
      { id: "p1", kind: "produce", dependsOn: ["a"], config: { token: "one" } },
      { id: "p2", kind: "produce", dependsOn: ["a"], config: { token: "two" } },
      { id: "f", kind: "forward", dependsOn: ["p1", "p2"], config: { types: ["token"] } },
      { id: "s", kind: "sink", dependsOn: ["a", "f"], config: null },
    ],
  });

  assertEquals(result.status, "completed");
  assertEquals(
    seen.map(({ data, producedBy }) => [data, producedBy]),
    [
      ["one", "f"],
      ["two", "f"],
    ],
  );
});

test("FlowRunner -- unions same-type artifacts in dependsOn order", async () => {
  let seen: string[] = [];
  const flow = new FlowRunner({
    steps: {
      ...steps,
      sink: testStep({
        config: Schema.Null,
        run: (_, { inputs }) =>
          Effect.gen(function* () {
            seen = yield* inputs.of(token);
            return [];
          }),
      }),
    },
  });

  const result = await runFlow(flow, {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
      {
        id: "p1",
        kind: "produce",
        dependsOn: ["a"],
        config: { token: "one" },
      },
      {
        id: "p2",
        kind: "produce",
        dependsOn: ["a"],
        config: { token: "two" },
      },
      { id: "s", kind: "sink", dependsOn: ["p1", "p2"], config: null },
    ],
  });

  assertEquals(result.status, "completed");
  assertEquals(seen, ["one", "two"]);
});

test("FlowRunner -- delivers a custom event while the node still runs", async () => {
  // Fails if the runner holds custom events until the node ends.
  let deliveredDuringRun = false;
  let running = true;
  const flow = new FlowRunner({
    steps: {
      ...steps,
      produce: testStep({
        config: Token,
        run: (_, { emit }) =>
          Effect.gen(function* () {
            yield* emit({ kind: "produced", content: "early" });
            yield* Effect.sleep(20);
            running = false;
            return [];
          }),
      }),
    },
    onEvent: (event) =>
      Effect.sync(() => {
        if (event.type === "custom") deliveredDuringRun = running;
      }),
  });

  await runFlow(flow, {
    nodes: [{ id: "p", kind: "produce", dependsOn: [], config: { token: "t" } }],
  });

  assert(deliveredDuringRun);
});

test("FlowRunner -- keeps custom events in emission order", async () => {
  const seen: string[] = [];
  const flow = new FlowRunner({
    steps: {
      ...steps,
      produce: testStep({
        config: Token,
        run: (_, { emit }) =>
          Effect.gen(function* () {
            for (const text of ["one", "two", "three"]) {
              yield* emit({ kind: "produced", content: text });
              yield* Effect.sleep(1);
            }
            return [];
          }),
      }),
    },
    onEvent: (event) =>
      Effect.sync(() => {
        if (event.type === "custom" && event.event.kind === "produced") {
          seen.push(event.event.content);
        }
      }),
  });

  await runFlow(flow, {
    nodes: [{ id: "p", kind: "produce", dependsOn: [], config: { token: "t" } }],
  });

  assertEquals(seen, ["one", "two", "three"]);
});

test("FlowRunner -- emits the events of a failing node too", async () => {
  let delivered = false;
  let running = true;
  const flow = new FlowRunner({
    steps: {
      ...steps,
      boom: testStep({
        config: Schema.Null,
        run: (_, { emit }) =>
          Effect.gen(function* () {
            yield* emit({ kind: "produced", content: "before the throw" });
            running = false;
            return yield* Effect.fail(new Error("boom"));
          }),
      }),
    },
    onEvent: (event) =>
      Effect.sync(() => {
        if (event.type === "custom") delivered = running;
      }),
  });

  const result = await runFlow(flow, {
    nodes: [{ id: "b", kind: "boom", dependsOn: [], config: null }],
  });

  assertEquals(result.status, "failed");
  assert(delivered);
});

test("FlowRunner -- a listener defect is dropped, not failed into the run", async () => {
  const flow = new FlowRunner({
    steps,
    onEvent: () => Effect.die(new Error("listener fault")),
  });

  const result = await runFlow(flow, {
    nodes: [{ id: "a", kind: "source", dependsOn: [], config: { text: "x" } }],
  });

  assertEquals(result.status, "completed");
});

test("FlowRunner -- rejects broken graphs before running", async () => {
  const flow = new FlowRunner({ steps });

  await assertRejects(
    () =>
      runFlow(flow, {
        nodes: [
          { id: "a", kind: "source", dependsOn: [], config: { text: "x" } },
          { id: "a", kind: "produce", dependsOn: [], config: { token: "t" } },
        ],
      }),
    Error,
    'duplicate node id "a"',
  );

  await assertRejects(
    () =>
      runFlow(flow, {
        nodes: [{ id: "a", kind: "produce", dependsOn: [], config: { token: 1 } }],
      }),
    Error,
    'node "a" has an invalid config for kind "produce"',
  );

  await assertRejects(
    () =>
      runFlow(flow, {
        nodes: [
          { id: "a", kind: "source", dependsOn: [], config: { text: "x" } },
          {
            id: "b",
            kind: "produce",
            dependsOn: ["ghost"],
            config: { token: "t" },
          },
        ],
      }),
    Error,
    'unknown node "ghost"',
  );

  await assertRejects(
    () =>
      runFlow(flow, {
        nodes: [
          {
            id: "a",
            kind: "produce",
            dependsOn: ["b"],
            config: { token: "t" },
          },
          {
            id: "b",
            kind: "produce",
            dependsOn: ["a"],
            config: { token: "t" },
          },
        ],
      }),
    Error,
    "cycle",
  );
});

test("FlowRunner -- blocks nodes downstream of a failure", async () => {
  const flow = new FlowRunner({ steps });

  const result = await runFlow(flow, {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
      { id: "b", kind: "boom", dependsOn: ["a"], config: null },
      { id: "c", kind: "produce", dependsOn: ["b"], config: { token: "t" } },
      {
        id: "d",
        kind: "produce",
        dependsOn: ["a"],
        config: { token: "side" },
      },
      // One failed and one completed dep: e never runs.
      {
        id: "e",
        kind: "produce",
        dependsOn: ["b", "d"],
        config: { token: "t" },
      },
    ],
  });

  assertEquals(result.status, "failed");
  assertEquals(result.errors, ["boom"]);
  assertEquals(result.artifacts, [
    { type: "content", data: "alpha", producedBy: "a" },
    { type: "token", data: "side", producedBy: "d" },
  ]);
  assertEquals(
    result.nodeRuns.map((run) => [run.nodeId, run.status]),
    [
      ["a", "completed"],
      ["b", "failed"],
      ["c", "blocked"],
      ["d", "completed"],
      ["e", "blocked"],
    ],
  );
  assertEquals(
    result.nodeRuns.find((run) => run.nodeId === "c"),
    { nodeId: "c", status: "blocked", reason: 'dependency "b" failed: boom' },
  );
});

test("FlowRunner -- records a skipped node and runs its dependents without its output", async () => {
  let seen: readonly string[] = [];
  const flow = new FlowRunner({
    steps: {
      ...steps,
      produce: testStep({ config: Token, run: () => Effect.succeed(skip("nothing to do")) }),
      sink: testStep({
        config: Schema.Null,
        run: (_, { inputs }) =>
          Effect.gen(function* () {
            seen = yield* inputs.of(content);
            return [];
          }),
      }),
    },
  });

  const result = await runFlow(flow, {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
      { id: "p", kind: "produce", dependsOn: ["a"], config: { token: "one" } },
      { id: "s", kind: "sink", dependsOn: ["a", "p"], config: null },
    ],
  });

  assertEquals(result.status, "completed");
  const skipped = result.nodeRuns.find((run) => run.nodeId === "p");
  assert(skipped?.status === "skipped");
  assertEquals(skipped.reason, "nothing to do");
  assert(skipped.completedAt >= skipped.startedAt);
  assertEquals(result.nodeRuns.find((run) => run.nodeId === "s")?.status, "completed");
  assertEquals(seen, ["alpha"]);
});

test("FlowRunner -- keeps independent branches running after a failure", async () => {
  const flow = new FlowRunner({
    steps: {
      ...steps,
      produce: testStep({
        config: Token,
        run: ({ token: value }, { artifact }) =>
          Effect.gen(function* () {
            yield* Effect.sleep(5);
            return [yield* artifact(token, value)];
          }),
      }),
    },
  });

  const result = await runFlow(flow, {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
      { id: "b", kind: "boom", dependsOn: ["a"], config: null },
      { id: "p", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
      { id: "d", kind: "produce", dependsOn: ["p"], config: { token: "t2" } },
    ],
  });

  // The failure lands while p is still in flight; d runs anyway and commits.
  assertEquals(result.status, "failed");
  assertEquals(result.errors, ["boom"]);
  assertEquals(
    result.nodeRuns.map((run) => [run.nodeId, run.status]),
    [
      ["a", "completed"],
      ["b", "failed"],
      ["p", "completed"],
      ["d", "completed"],
    ],
  );
});

test("FlowRunner -- accumulates failures from concurrent nodes", async () => {
  const flow = new FlowRunner({ steps });

  const result = await runFlow(flow, {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
      { id: "b", kind: "boom", dependsOn: ["a"], config: null },
      { id: "c", kind: "boom", dependsOn: ["a"], config: null },
    ],
  });

  assertEquals(result.status, "failed");
  assertEquals(result.errors, ["boom", "boom"]);
});

test("FlowRunner -- respects maxConcurrency", async () => {
  let active = 0;
  let peak = 0;
  const flow = new FlowRunner({
    steps: {
      ...steps,
      produce: testStep({
        config: Token,
        run: ({ token: value }, { artifact }) =>
          Effect.gen(function* () {
            active += 1;
            peak = Math.max(peak, active);
            yield* Effect.sleep(5);
            active -= 1;
            return [yield* artifact(token, value)];
          }),
      }),
    },
    maxConcurrency: 1,
  });

  const result = await runFlow(flow, {
    nodes: [
      { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
      { id: "p1", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
      { id: "p2", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
      { id: "p3", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
    ],
  });

  assertEquals(result.status, "completed");
  assertEquals(peak, 1);
});

test("FlowRunner -- a resumed node does not re-run and seeds its artifacts", async () => {
  let ran = false;
  const events: FlowEvent<Produced>[] = [];
  const flow = new FlowRunner({
    steps: {
      ...steps,
      source: testStep({
        config: Text,
        run: (_, { artifact }) => {
          ran = true;
          return Effect.all([artifact(content, "fresh")]);
        },
      }),
    },
    onEvent: (event) => Effect.sync(() => events.push(event)),
  });

  const result = await runFlow(
    flow,
    {
      nodes: [{ id: "a", kind: "source", dependsOn: [], config: { text: "x" } }],
    },
    {
      completed: new Map([["a", [{ type: "content", data: "earlier", producedBy: "a" }]]]),
    },
  );

  assertEquals(ran, false);
  assertEquals(result.status, "completed");
  assertEquals(result.artifacts, [{ type: "content", data: "earlier", producedBy: "a" }]);
  assertEquals(events, []);
  assertEquals(result.nodeRuns, []);
});

test("FlowRunner -- a resumed node feeds its dependents", async () => {
  let seen: string[] = [];
  const flow = new FlowRunner({
    steps: {
      ...steps,
      sink: testStep({
        config: Schema.Null,
        run: (_, { inputs, artifact }) =>
          Effect.gen(function* () {
            seen = yield* inputs.of(token);
            return [yield* artifact(content, "done")];
          }),
      }),
    },
  });

  const result = await runFlow(
    flow,
    {
      nodes: [
        { id: "a", kind: "source", dependsOn: [], config: { text: "x" } },
        { id: "p", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
        { id: "s", kind: "sink", dependsOn: ["p"], config: null },
      ],
    },
    {
      completed: new Map([["a", [{ type: "content", data: "earlier", producedBy: "a" }]]]),
    },
  );

  assertEquals(result.status, "completed");
  assertEquals(seen, ["t"]);
  assertEquals(
    result.nodeRuns.map((run) => [run.nodeId, run.status]),
    [
      ["p", "completed"],
      ["s", "completed"],
    ],
  );
});

test("FlowRunner -- a resumed node is not reported as blocked", async () => {
  const flow = new FlowRunner({ steps });

  const result = await runFlow(
    flow,
    {
      nodes: [
        { id: "a", kind: "source", dependsOn: [], config: { text: "x" } },
        { id: "p", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
      ],
    },
    {
      completed: new Map([["a", [{ type: "content", data: "earlier", producedBy: "a" }]]]),
    },
  );

  assertEquals(
    result.nodeRuns.some((run) => run.nodeId === "a"),
    false,
  );
  assertEquals(result.errors, []);
});

test("FlowRunner -- ignores a completed entry the graph no longer has", async () => {
  const flow = new FlowRunner({ steps });

  const result = await runFlow(
    flow,
    {
      nodes: [{ id: "a", kind: "source", dependsOn: [], config: { text: "x" } }],
    },
    {
      completed: new Map([
        ["retired", [{ type: "content", data: "stale", producedBy: "retired" }]],
      ]),
    },
  );

  assertEquals(result.status, "completed");
  assertEquals(
    result.nodeRuns.map((run) => run.nodeId),
    ["a"],
  );
  // The retired node's artifact must not reach the result either.
  assertEquals(result.artifacts, [{ type: "content", data: "x", producedBy: "a" }]);
});

test("FlowRunner -- completes an empty graph", async () => {
  const flow = new FlowRunner({ steps });
  const result = await runFlow(flow, { nodes: [] });

  assertEquals(result.status, "completed");
  assertEquals(result.nodeRuns, []);
  assertEquals(result.artifacts, []);
});

test("FlowRunner -- records what a completed node committed on node_end", async () => {
  const events: FlowEvent<Produced>[] = [];
  const flow = new FlowRunner({
    steps,
    onEvent: (event) => Effect.sync(() => events.push(event)),
  });

  await runFlow(flow, {
    nodes: [{ id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } }],
  });

  const end = events.find((event) => event.type === "node_end");
  assertEquals(end?.run.status, "completed");
  assertEquals(end?.run.status === "completed" ? end.run.artifacts : undefined, [
    { type: "content", data: "alpha", producedBy: "a" },
  ]);
});

test("FlowRunner -- a node that produces nothing records an empty artifact list", async () => {
  const events: FlowEvent<Produced>[] = [];
  const flow = new FlowRunner({
    steps: {
      ...steps,
      sink: testStep({ config: Schema.Null, run: () => Effect.succeed([]) }),
    },
    onEvent: (event) => Effect.sync(() => events.push(event)),
  });

  await runFlow(flow, {
    nodes: [{ id: "s", kind: "sink", dependsOn: [], config: null }],
  });

  const end = events.find((event) => event.type === "node_end");
  assertEquals(end?.run.status === "completed" ? end.run.artifacts : undefined, []);
});

test("FlowRunner -- a failed node records no artifacts", async () => {
  const events: FlowEvent<Produced>[] = [];
  const flow = new FlowRunner({
    steps,
    onEvent: (event) => Effect.sync(() => events.push(event)),
  });

  await runFlow(flow, {
    nodes: [{ id: "b", kind: "boom", dependsOn: [], config: null }],
  });

  const end = events.find((event) => event.type === "node_end");
  assertEquals(end?.run.status, "failed");
  assertEquals("artifacts" in (end?.run ?? {}), false);
});

test("FlowRunner -- fails a node on an artifact its schema rejects", async () => {
  const short = artifactType("token", Schema.String.check(Schema.isMaxLength(3)));
  const flow = new FlowRunner({
    steps: {
      ...steps,
      produce: testStep({
        config: Token,
        run: (_, { artifact }) => Effect.all([artifact(short, "toolong")]),
      }),
    },
  });

  const result = await runFlow(flow, {
    nodes: [
      { id: "s", kind: "source", dependsOn: [], config: { text: "x" } },
      { id: "p", kind: "produce", dependsOn: ["s"], config: { token: "t" } },
      { id: "k", kind: "sink", dependsOn: ["p"], config: null },
    ],
  });

  assertEquals(result.status, "failed");
  assert(result.errors[0]?.startsWith('artifact "token":'));
  assertEquals(
    result.nodeRuns.map((run) => [run.nodeId, run.status]),
    [
      ["s", "completed"],
      ["p", "failed"],
      ["k", "blocked"],
    ],
  );
});
