import { assert, assertEquals } from "@std/assert";
import { Effect, Result, Schema } from "effect";
import { test } from "vitest";

import { fromJsonSchema } from "#/json_schema.ts";
import { MarkProposals } from "#/reviews/outputs/marks.ts";
import { Summary } from "#/reviews/outputs/summary.ts";
import { numberLines } from "#/text/lines.ts";

import type { ModelCallRecord } from "./service.ts";
import { createStubModelClient, type StubModelOptions } from "./stub.ts";

const ESSAY = [
  "# On Writing Roughly",
  "",
  "A first draft is permission to be bad.",
  "Revision is where the writing actually happens.",
  "Read the finished piece aloud before you keep it.",
].join("\n");

const LABELS = "- grammar: Grammar, mechanics, usage\n- structure: Organization and flow";

const PROMPT = ["Mark it.", LABELS, numberLines(ESSAY)].join("\n\n");

const answer = <A>(
  schema: Schema.Codec<A, Schema.Json>,
  prompt: string,
  options?: StubModelOptions,
) =>
  Effect.runPromise(createStubModelClient(options).callModelStructured(prompt, schema, ["stub"]));

test("stub -- quotes prose lines of the prompt, with their numbers and the listed labels", async () => {
  const { marks } = await answer(MarkProposals, PROMPT);

  assertEquals(marks, [
    {
      selectedText: "A first draft is permission to be bad.",
      comment: "Stub comment.",
      label: "grammar",
      lineHint: 3,
    },
    {
      selectedText: "Revision is where the writing actually happens.",
      comment: "Stub comment.",
      label: "structure",
      lineHint: 4,
    },
  ]);
});

test("stub -- makes up the first quotes, and quotes real lines once the prompt repeats one", async () => {
  const first = await answer(MarkProposals, PROMPT, { faultyProposals: 1 });
  assertEquals(
    first.marks.map(({ selectedText }) => selectedText),
    ["ghost span 1", "Revision is where the writing actually happens."],
  );

  const repair = [
    "Repair these.",
    LABELS,
    `- selectedText: ghost span 1\n  context: |-\n${numberLines(ESSAY, { from: 4, to: 5 })}`,
  ].join("\n\n");
  const repaired = await answer(MarkProposals, repair, { faultyProposals: 1 });
  assertEquals(
    repaired.marks.map(({ selectedText, lineHint }) => [selectedText, lineHint]),
    [
      ["Revision is where the writing actually happens.", 4],
      ["Read the finished piece aloud before you keep", 5],
    ],
  );
});

test("stub -- takes no labels from YAML fields with numbers", async () => {
  const prompt = [PROMPT, "- first_line: 3\n  last_line: 5"].join("\n\n");

  const { marks } = await answer(MarkProposals, prompt);

  assertEquals(
    marks.map(({ label }) => label),
    ["grammar", "structure"],
  );
});

test("stub -- answers any schema from its shape", async () => {
  const analysis = fromJsonSchema({
    type: "object",
    required: ["thesis", "outline"],
    properties: {
      thesis: { type: "string" },
      audience: { type: "string" },
      outline: {
        type: "array",
        items: {
          type: "object",
          required: ["first_line", "gist"],
          properties: { first_line: { type: "integer" }, gist: { type: "string" } },
        },
      },
    },
  });
  assert(Result.isSuccess(analysis));

  assertEquals(await answer(analysis.success, PROMPT), {
    thesis: "Stub thesis.",
    outline: [
      { first_line: 1, gist: "Stub gist." },
      { first_line: 1, gist: "Stub gist." },
    ],
  });
  assertEquals(await answer(Summary, PROMPT), { summary: "Stub summary." });
});

test("stub -- reports the delay as the call duration", async () => {
  const calls: ModelCallRecord[] = [];
  await Effect.runPromise(
    createStubModelClient({ delayMs: 5 }).callModelStructured(PROMPT, MarkProposals, ["stub"], {
      onModelCall: (call) => Effect.sync(() => void calls.push(call)),
    }),
  );

  assertEquals(calls, [{ model: "stub", durationMs: 5 }]);
});
