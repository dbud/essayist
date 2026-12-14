import { it } from "@effect/vitest";
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { Deferred, Effect, Schema } from "effect";

import { type Artifact, artifactType } from "./artifact.ts";
import { forwardStep } from "./forward.ts";
import type { FlowNode } from "./graph.ts";
import { type FlowEvent, FlowRunner } from "./runner.ts";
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
        yield* emit({ kind: "produced", content: yield* Effect.fromResult(inputs.one(content)) });
        return [yield* artifact(token, value)];
      }),
  }),
  boom: testStep({ config: Schema.Null, run: () => Effect.fail(new Error("boom")) }),
  sink: testStep({
    config: Schema.Null,
    run: (_, { inputs, artifact }) =>
      Effect.gen(function* () {
        const tokens = yield* Effect.fromResult(inputs.of(token));
        return [yield* artifact(content, tokens.join(","))];
      }),
  }),
};

it.effect("FlowRunner -- emit returns undefined, so callers cannot leak a value", () =>
  Effect.gen(function* () {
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

    yield* flow.run({
      nodes: [
        { id: "s", kind: "source", dependsOn: [], config: { text: "x" } },
        { id: "p", kind: "produce", dependsOn: ["s"], config: { token: "t" } },
      ],
    });

    assertEquals(emitted, [undefined]);
  }),
);

it.effect("FlowRunner -- commits artifacts along a chain", () =>
  Effect.gen(function* () {
    const events: FlowEvent<Produced>[] = [];
    const flow = new FlowRunner({
      steps,
      onEvent: (event) => Effect.sync(() => events.push(event)),
    });

    const result = yield* flow.run({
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
  }),
);

it.effect("FlowRunner -- inputs.from gives the inputs output by a dependency", () =>
  Effect.gen(function* () {
    let seen: readonly Artifact[] = [];
    const flow = new FlowRunner({
      steps: {
        ...steps,
        forward: forwardStep,
        sink: testStep({
          config: Schema.Null,
          run: (_, { inputs }) => {
            seen = inputs.from("f").all;
            return Effect.succeed([]);
          },
        }),
      },
    });

    const result = yield* flow.run({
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
  }),
);

it.effect("FlowRunner -- unions same-type artifacts in dependsOn order", () =>
  Effect.gen(function* () {
    let seen: string[] = [];
    const flow = new FlowRunner({
      steps: {
        ...steps,
        sink: testStep({
          config: Schema.Null,
          run: (_, { inputs }) =>
            Effect.gen(function* () {
              seen = yield* Effect.fromResult(inputs.of(token));
              return [];
            }),
        }),
      },
    });

    const result = yield* flow.run({
      nodes: [
        { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
        { id: "p1", kind: "produce", dependsOn: ["a"], config: { token: "one" } },
        { id: "p2", kind: "produce", dependsOn: ["a"], config: { token: "two" } },
        { id: "s", kind: "sink", dependsOn: ["p1", "p2"], config: null },
      ],
    });

    assertEquals(result.status, "completed");
    assertEquals(seen, ["one", "two"]);
  }),
);

it.effect("FlowRunner -- delivers a custom event while the node still runs", () =>
  Effect.gen(function* () {
    const log: string[] = [];
    const flow = new FlowRunner({
      steps: {
        ...steps,
        produce: testStep({
          config: Token,
          run: (_, { emit }) =>
            Effect.gen(function* () {
              yield* emit({ kind: "produced", content: "early" });
              log.push("after emit");
              return [];
            }),
        }),
      },
      onEvent: (event) =>
        Effect.sync(() => {
          if (event.type === "custom") log.push("delivered");
        }),
    });

    yield* flow.run({
      nodes: [{ id: "p", kind: "produce", dependsOn: [], config: { token: "t" } }],
    });

    assertEquals(log, ["delivered", "after emit"]);
  }),
);

it.effect("FlowRunner -- keeps custom events in emission order", () =>
  Effect.gen(function* () {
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
              }
              return [];
            }),
        }),
      },
      onEvent: (event) =>
        Effect.sync(() => {
          if (event.type === "custom") seen.push(event.event.content);
        }),
    });

    yield* flow.run({
      nodes: [{ id: "p", kind: "produce", dependsOn: [], config: { token: "t" } }],
    });

    assertEquals(seen, ["one", "two", "three"]);
  }),
);

it.effect("FlowRunner -- emits the events of a failing node too", () =>
  Effect.gen(function* () {
    const delivered: string[] = [];
    const flow = new FlowRunner({
      steps: {
        ...steps,
        boom: testStep({
          config: Schema.Null,
          run: (_, { emit }) =>
            Effect.gen(function* () {
              yield* emit({ kind: "produced", content: "before the failure" });
              return yield* Effect.fail(new Error("boom"));
            }),
        }),
      },
      onEvent: (event) =>
        Effect.sync(() => {
          if (event.type === "custom") delivered.push(event.event.content);
        }),
    });

    const result = yield* flow.run({
      nodes: [{ id: "b", kind: "boom", dependsOn: [], config: null }],
    });

    assertEquals(result.status, "failed");
    assertEquals(delivered, ["before the failure"]);
  }),
);

it.effect("FlowRunner -- a listener defect is dropped, not failed into the run", () =>
  Effect.gen(function* () {
    const flow = new FlowRunner({
      steps,
      onEvent: () => Effect.die(new Error("listener fault")),
    });

    const result = yield* flow.run({
      nodes: [{ id: "a", kind: "source", dependsOn: [], config: { text: "x" } }],
    });

    assertEquals(result.status, "completed");
  }),
);

it.effect("FlowRunner -- rejects broken graphs before running", () =>
  Effect.gen(function* () {
    const flow = new FlowRunner({ steps });
    const refusal = (nodes: readonly FlowNode[]) =>
      Effect.map(Effect.flip(flow.run({ nodes })), (error) => error.message);

    assertStringIncludes(
      yield* refusal([
        { id: "a", kind: "source", dependsOn: [], config: { text: "x" } },
        { id: "a", kind: "produce", dependsOn: [], config: { token: "t" } },
      ]),
      'duplicate node id "a"',
    );

    assertStringIncludes(
      yield* refusal([{ id: "a", kind: "produce", dependsOn: [], config: { token: 1 } }]),
      'node "a" has an invalid config for kind "produce"',
    );

    assertStringIncludes(
      yield* refusal([
        { id: "a", kind: "source", dependsOn: [], config: { text: "x" } },
        { id: "b", kind: "produce", dependsOn: ["ghost"], config: { token: "t" } },
      ]),
      'unknown node "ghost"',
    );

    assertStringIncludes(
      yield* refusal([
        { id: "a", kind: "produce", dependsOn: ["b"], config: { token: "t" } },
        { id: "b", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
      ]),
      "cycle",
    );
  }),
);

it.effect("FlowRunner -- blocks nodes downstream of a failure", () =>
  Effect.gen(function* () {
    const flow = new FlowRunner({ steps });

    const result = yield* flow.run({
      nodes: [
        { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
        { id: "b", kind: "boom", dependsOn: ["a"], config: null },
        { id: "c", kind: "produce", dependsOn: ["b"], config: { token: "t" } },
        { id: "d", kind: "produce", dependsOn: ["a"], config: { token: "side" } },
        // One failed and one completed dep: e never runs.
        { id: "e", kind: "produce", dependsOn: ["b", "d"], config: { token: "t" } },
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
  }),
);

it.effect("FlowRunner -- records a skipped node and runs its dependents without its output", () =>
  Effect.gen(function* () {
    let seen: readonly string[] = [];
    const flow = new FlowRunner({
      steps: {
        ...steps,
        produce: testStep({ config: Token, run: () => Effect.succeed(skip("nothing to do")) }),
        sink: testStep({
          config: Schema.Null,
          run: (_, { inputs }) =>
            Effect.gen(function* () {
              seen = yield* Effect.fromResult(inputs.of(content));
              return [];
            }),
        }),
      },
    });

    const result = yield* flow.run({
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
  }),
);

it.effect("FlowRunner -- keeps independent branches running after a failure", () =>
  Effect.gen(function* () {
    const failed = yield* Deferred.make<void>();
    const flow = new FlowRunner({
      steps: {
        ...steps,
        produce: testStep({
          config: Token,
          run: ({ token: value }, { artifact }) =>
            Effect.gen(function* () {
              yield* Deferred.await(failed);
              return [yield* artifact(token, value)];
            }),
        }),
      },
      onEvent: (event) =>
        event.type === "node_end" && event.nodeId === "b"
          ? Effect.asVoid(Deferred.succeed(failed, undefined))
          : Effect.void,
    });

    const result = yield* flow.run({
      nodes: [
        { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
        { id: "b", kind: "boom", dependsOn: ["a"], config: null },
        { id: "p", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
        { id: "d", kind: "produce", dependsOn: ["p"], config: { token: "t2" } },
      ],
    });

    // p ends only after b has failed, and d starts after p.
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
  }),
);

it.effect("FlowRunner -- accumulates failures from concurrent nodes", () =>
  Effect.gen(function* () {
    const flow = new FlowRunner({ steps });

    const result = yield* flow.run({
      nodes: [
        { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
        { id: "b", kind: "boom", dependsOn: ["a"], config: null },
        { id: "c", kind: "boom", dependsOn: ["a"], config: null },
      ],
    });

    assertEquals(result.status, "failed");
    assertEquals(result.errors, ["boom", "boom"]);
  }),
);

it.effect("FlowRunner -- respects maxConcurrency", () =>
  Effect.gen(function* () {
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
              yield* Effect.yieldNow;
              active -= 1;
              return [yield* artifact(token, value)];
            }),
        }),
      },
      maxConcurrency: 1,
    });

    const result = yield* flow.run({
      nodes: [
        { id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } },
        { id: "p1", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
        { id: "p2", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
        { id: "p3", kind: "produce", dependsOn: ["a"], config: { token: "t" } },
      ],
    });

    assertEquals(result.status, "completed");
    assertEquals(peak, 1);
  }),
);

it.effect("FlowRunner -- a resumed node does not re-run and seeds its artifacts", () =>
  Effect.gen(function* () {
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

    const result = yield* flow.run(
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
  }),
);

it.effect("FlowRunner -- a resumed node feeds its dependents", () =>
  Effect.gen(function* () {
    let seen: string[] = [];
    const flow = new FlowRunner({
      steps: {
        ...steps,
        sink: testStep({
          config: Schema.Null,
          run: (_, { inputs, artifact }) =>
            Effect.gen(function* () {
              seen = yield* Effect.fromResult(inputs.of(token));
              return [yield* artifact(content, "done")];
            }),
        }),
      },
    });

    const result = yield* flow.run(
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
  }),
);

it.effect("FlowRunner -- a resumed node is not reported as blocked", () =>
  Effect.gen(function* () {
    const flow = new FlowRunner({ steps });

    const result = yield* flow.run(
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
  }),
);

it.effect("FlowRunner -- ignores a completed entry the graph no longer has", () =>
  Effect.gen(function* () {
    const flow = new FlowRunner({ steps });

    const result = yield* flow.run(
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
    // The artifact of the retired node must not reach the result either.
    assertEquals(result.artifacts, [{ type: "content", data: "x", producedBy: "a" }]);
  }),
);

it.effect("FlowRunner -- completes an empty graph", () =>
  Effect.gen(function* () {
    const flow = new FlowRunner({ steps });
    const result = yield* flow.run({ nodes: [] });

    assertEquals(result.status, "completed");
    assertEquals(result.nodeRuns, []);
    assertEquals(result.artifacts, []);
  }),
);

it.effect("FlowRunner -- records what a completed node committed on node_end", () =>
  Effect.gen(function* () {
    const events: FlowEvent<Produced>[] = [];
    const flow = new FlowRunner({
      steps,
      onEvent: (event) => Effect.sync(() => events.push(event)),
    });

    yield* flow.run({
      nodes: [{ id: "a", kind: "source", dependsOn: [], config: { text: "alpha" } }],
    });

    const end = events.find((event) => event.type === "node_end");
    assertEquals(end?.run.status, "completed");
    assertEquals(end?.run.status === "completed" ? end.run.artifacts : undefined, [
      { type: "content", data: "alpha", producedBy: "a" },
    ]);
  }),
);

it.effect("FlowRunner -- a node that produces nothing records an empty artifact list", () =>
  Effect.gen(function* () {
    const events: FlowEvent<Produced>[] = [];
    const flow = new FlowRunner({
      steps: {
        ...steps,
        sink: testStep({ config: Schema.Null, run: () => Effect.succeed([]) }),
      },
      onEvent: (event) => Effect.sync(() => events.push(event)),
    });

    yield* flow.run({
      nodes: [{ id: "s", kind: "sink", dependsOn: [], config: null }],
    });

    const end = events.find((event) => event.type === "node_end");
    assertEquals(end?.run.status === "completed" ? end.run.artifacts : undefined, []);
  }),
);

it.effect("FlowRunner -- a failed node records no artifacts", () =>
  Effect.gen(function* () {
    const events: FlowEvent<Produced>[] = [];
    const flow = new FlowRunner({
      steps,
      onEvent: (event) => Effect.sync(() => events.push(event)),
    });

    yield* flow.run({
      nodes: [{ id: "b", kind: "boom", dependsOn: [], config: null }],
    });

    const end = events.find((event) => event.type === "node_end");
    assertEquals(end?.run.status, "failed");
    assertEquals("artifacts" in (end?.run ?? {}), false);
  }),
);

it.effect("FlowRunner -- fails a node on an artifact its schema rejects", () =>
  Effect.gen(function* () {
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

    const result = yield* flow.run({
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
  }),
);
