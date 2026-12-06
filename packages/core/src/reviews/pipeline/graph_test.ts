import { assertEquals, assertRejects } from "@std/assert";
import { Effect } from "effect";
import { test } from "vitest";

import { category, reviewPass } from "#/config/testing.ts";
import type { ResolvedReviewPass, ReviewUnit } from "#/config/types.ts";
import type { ForwardSpec } from "#/flow/forward.ts";

import { buildReviewGraph } from "./graph.ts";
import type { MarkContext } from "./steps/mark.ts";

const PROMPTS = {
  system: "You are an editor.",
  directive: "Review the essay.",
  instructions: "",
  categories: "",
};

const APPLY_PAYLOAD: MarkContext = {
  fileId: "f",
  versionId: "v1",
  runId: "r",
  categories: [category({ id: "grammar", label: "grammar" })],
};

const COLLECT_PAYLOAD: ForwardSpec = { types: ["mark.placed"] };

function unitFixture(partial: Partial<ReviewUnit> & Pick<ReviewUnit, "id">): ReviewUnit {
  return { promptKey: "dir", ...partial };
}

function passFixture(units: ReviewUnit[]): ResolvedReviewPass {
  return {
    pass: reviewPass({
      id: "essay-review",
      name: "Essay review",
      systemPromptKey: "sys",
      modelPoolId: "pool",
      units,
    }),
    units: units.map((unit) => ({
      id: unit.id,
      prompts: PROMPTS,
      pool: { id: "pool", name: "Pool", models: ["m/a"] },
      inputs: unit.inputs ?? [],
      ...(unit.attempt && {
        attempt: {
          categories: [category({ id: "grammar", label: "grammar" })],
          repairRounds: unit.attempt.repairRounds ?? 1,
        },
      }),
      ...(unit.summary && { summary: true }),
    })),
    artifacts: {},
  };
}

test("buildReviewGraph -- decomposes a pass into nodes", () => {
  const pass = passFixture([
    unitFixture({ id: "analyze" }),
    unitFixture({
      id: "mechanics",
      attempt: { allowedCategoryIds: ["grammar"] },
      inputs: ["analyze"],
    }),
    unitFixture({ id: "summary", summary: true, inputs: ["analyze"] }),
  ]);
  const { graph } = Effect.runSync(
    buildReviewGraph(pass, {
      runId: "r",
      fileId: "f",
      versionId: "v1",
    }),
  );

  assertEquals(
    graph.nodes.map((node) => [node.id, node.kind, node.dependsOn]),
    [
      ["content", "source", []],
      ["analyze", "model.call", ["content"]],
      ["mechanics.propose", "mark.propose", ["analyze", "content"]],
      ["mechanics.apply", "mark.apply", ["mechanics.propose"]],
      ["mechanics.repair1.gate", "mark.repair.gate", ["mechanics.apply"]],
      ["mechanics.repair1.propose", "mark.propose.repair", ["mechanics.repair1.gate", "content"]],
      ["mechanics.repair1.apply", "mark.apply", ["mechanics.repair1.propose"]],
      ["mechanics.collect", "mark.collect", ["mechanics.apply", "mechanics.repair1.apply"]],
      ["summary", "model.call", ["analyze", "content"]],
    ],
  );
  const payloadOf = (id: string) => graph.nodes.find((node) => node.id === id)?.payload;
  assertEquals(payloadOf("analyze"), {
    prompts: PROMPTS,
    pool: pass.units[0].pool,
    output: "analysis",
    includeExample: true,
  });
  assertEquals(payloadOf("summary"), {
    prompts: PROMPTS,
    pool: pass.units[0].pool,
    output: "summary",
    includeExample: false,
  });
  assertEquals(payloadOf("mechanics.apply"), APPLY_PAYLOAD);
  assertEquals(payloadOf("mechanics.collect"), COLLECT_PAYLOAD);
});

test("buildReviewGraph -- unrolls two repair rounds in a chain", () => {
  const { graph } = Effect.runSync(
    buildReviewGraph(
      passFixture([
        unitFixture({
          id: "mechanics",
          attempt: { allowedCategoryIds: ["grammar"], repairRounds: 2 },
        }),
      ]),
      { runId: "r", fileId: "f", versionId: "v1" },
    ),
  );

  assertEquals(
    graph.nodes.map((node) => [node.id, node.kind, node.dependsOn]),
    [
      ["content", "source", []],
      ["mechanics.propose", "mark.propose", ["content"]],
      ["mechanics.apply", "mark.apply", ["mechanics.propose"]],
      ["mechanics.repair1.gate", "mark.repair.gate", ["mechanics.apply"]],
      ["mechanics.repair1.propose", "mark.propose.repair", ["mechanics.repair1.gate", "content"]],
      ["mechanics.repair1.apply", "mark.apply", ["mechanics.repair1.propose"]],
      ["mechanics.repair2.gate", "mark.repair.gate", ["mechanics.repair1.apply"]],
      ["mechanics.repair2.propose", "mark.propose.repair", ["mechanics.repair2.gate", "content"]],
      ["mechanics.repair2.apply", "mark.apply", ["mechanics.repair2.propose"]],
      [
        "mechanics.collect",
        "mark.collect",
        ["mechanics.apply", "mechanics.repair1.apply", "mechanics.repair2.apply"],
      ],
    ],
  );
});

test("buildReviewGraph -- a zero budget has no repair nodes", () => {
  const { graph } = Effect.runSync(
    buildReviewGraph(
      passFixture([
        unitFixture({
          id: "mechanics",
          attempt: { allowedCategoryIds: ["grammar"], repairRounds: 0 },
        }),
      ]),
      { runId: "r", fileId: "f", versionId: "v1" },
    ),
  );

  assertEquals(
    graph.nodes.map((node) => node.id),
    ["content", "mechanics.propose", "mechanics.apply", "mechanics.collect"],
  );
});

test("buildReviewGraph -- a unit input resolves to the unit's collect node", () => {
  const { graph } = Effect.runSync(
    buildReviewGraph(
      passFixture([
        unitFixture({
          id: "mechanics",
          attempt: { allowedCategoryIds: ["grammar"], repairRounds: 2 },
        }),
        unitFixture({ id: "summary", summary: true, inputs: ["mechanics"] }),
      ]),
      { runId: "r", fileId: "f", versionId: "v1" },
    ),
  );

  const summary = graph.nodes.find((node) => node.id === "summary");
  assertEquals(summary?.dependsOn, ["mechanics.collect", "content"]);
});

test("buildReviewGraph -- rejects an input that is not an earlier unit", async () => {
  const pass = passFixture([
    unitFixture({
      id: "mechanics",
      attempt: { allowedCategoryIds: ["grammar"] },
      inputs: ["ghost"],
    }),
  ]);

  await assertRejects(
    () => Effect.runPromise(buildReviewGraph(pass)),
    Error,
    'unit "mechanics" receives from "ghost", which is not an earlier unit',
  );
});
