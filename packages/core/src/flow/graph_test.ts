import { assertEquals, assertRejects } from "@std/assert";
import { Effect, Schema } from "effect";
import { test } from "vitest";

import { buildGraph, type UnitSpec } from "./graph.ts";
import { recipe } from "./registry.ts";
import type { FlowTypes } from "./types.ts";

interface TestTypes extends FlowTypes {
  nodes: { source: undefined; work: { size: number } };
  artifacts: { text: string };
  events: never;
}

interface Context {
  readonly source: string;
}

const testRecipe = recipe<TestTypes, Context>();

/** One node per unit, or a chain of `size` nodes ending in `<id>.end`. */
const recipes = {
  single: testRecipe({
    settings: Schema.Struct({ size: Schema.Int }),
    expand: ({ id, inputs, settings }, { source }) => ({
      nodes: [{ id, kind: "work", dependsOn: [...inputs, source], payload: settings }],
      terminal: id,
    }),
  }),
  chain: testRecipe({
    settings: Schema.Struct({ size: Schema.Int }),
    expand: ({ id, inputs, settings }, { source }) => {
      const ids = Array.from({ length: settings.size }, (_, i) => `${id}.${i}`);
      return {
        nodes: ids.map((nodeId, i) => ({
          id: nodeId,
          kind: "work" as const,
          dependsOn: i === 0 ? [...inputs, source] : [ids[i - 1]],
          payload: settings,
        })),
        terminal: ids.at(-1) ?? id,
      };
    },
  }),
  outside: testRecipe({
    settings: Schema.Struct({}),
    expand: ({ id }) => ({
      nodes: [{ id, kind: "work", dependsOn: [], payload: { size: 1 } }],
      terminal: "elsewhere",
    }),
  }),
};

const source = { id: "src", kind: "source" as const, dependsOn: [] };

const build = (units: UnitSpec[]) =>
  Effect.runPromise(buildGraph(recipes, units, { source: "src" }, [source]));

test("buildGraph -- expands units after the base nodes and wires inputs to terminals", async () => {
  const built = await build([
    { id: "a", recipe: "chain", inputs: [], settings: { size: 2 } },
    { id: "b", recipe: "single", inputs: ["a"], settings: { size: 1 } },
  ]);

  assertEquals(
    built.graph.nodes.map((node) => [node.id, node.dependsOn]),
    [
      ["src", []],
      ["a.0", ["src"]],
      ["a.1", ["a.0"]],
      ["b", ["a.1", "src"]],
    ],
  );
  assertEquals(
    built.units,
    new Map([
      ["a", ["a.0", "a.1"]],
      ["b", ["b"]],
    ]),
  );
});

test("buildGraph -- rejects units it cannot expand", async () => {
  const rejects = (units: UnitSpec[], message: string) =>
    assertRejects(() => build(units), Error, message);

  await rejects(
    [{ id: "a", recipe: "missing", inputs: [], settings: {} }],
    'unit "a" has unknown recipe "missing"',
  );
  await rejects(
    [{ id: "a", recipe: "single", inputs: [], settings: { size: "big" } }],
    'unit "a" has invalid settings:',
  );
  await rejects(
    [
      { id: "a", recipe: "single", inputs: ["b"], settings: { size: 1 } },
      { id: "b", recipe: "single", inputs: [], settings: { size: 1 } },
    ],
    'unit "a" receives from "b", which is not an earlier unit',
  );
  await rejects(
    [
      { id: "a", recipe: "single", inputs: [], settings: { size: 1 } },
      { id: "a", recipe: "single", inputs: [], settings: { size: 1 } },
    ],
    'duplicate unit id "a"',
  );
  await rejects(
    [{ id: "src", recipe: "single", inputs: [], settings: { size: 1 } }],
    'unit "src" repeats node id "src"',
  );
  await rejects(
    [{ id: "a", recipe: "outside", inputs: [], settings: {} }],
    'unit "a" has terminal "elsewhere" outside its nodes',
  );
});
