import { assert, assertEquals } from "@std/assert";
import { Effect, Result, Schema } from "effect";
import { test } from "vitest";

import { fromJsonSchema, toJsonSchema } from "#/json_schema.ts";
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

const essayLines = ESSAY.split("\n");

/** Whether a mark quotes a phrase of the essay line its hint names. */
const quotesItsLine = ({ selectedText, lineHint }: { selectedText: string; lineHint?: number }) =>
  lineHint !== undefined && essayLines[lineHint - 1].includes(selectedText);

const answer = <A>(
  schema: Schema.Codec<A, Schema.Json>,
  prompt: string,
  options?: StubModelOptions,
) =>
  Effect.runPromise(createStubModelClient(options).callModelStructured(prompt, schema, ["stub"]));

test("stub -- quotes prose lines of the prompt, with their numbers and the listed labels", async () => {
  const { marks } = await answer(MarkProposals, PROMPT);

  assertEquals(marks.length, 2);
  assert(marks.every(quotesItsLine));
  assert(marks.every(({ lineHint }) => lineHint !== undefined && lineHint >= 3));
  assertEquals(new Set(marks.map(({ lineHint }) => lineHint)).size, 2);
  assertEquals(
    marks.map(({ label }) => label),
    ["grammar", "structure"],
  );
  assertEquals(
    marks.map(({ comment }) => comment),
    marks.map(({ selectedText, lineHint }) => `Stub note on line ${lineHint}: "${selectedText}"`),
  );
});

test("stub -- makes up the first quotes, and quotes real lines once the prompt repeats one", async () => {
  const first = await answer(MarkProposals, PROMPT, { faultyProposals: 1 });
  assertEquals(first.marks[0].selectedText, "ghost span 1");
  assert(quotesItsLine(first.marks[1]));

  const repair = [
    "Repair these.",
    LABELS,
    `- selectedText: ghost span 1\n  context: |-\n${numberLines(ESSAY, { from: 4, to: 5 })}`,
  ].join("\n\n");
  const repaired = await answer(MarkProposals, repair, { faultyProposals: 1 });
  assertEquals(repaired.marks.length, 1);
  assert(quotesItsLine(repaired.marks[0]));
  assert([4, 5].includes(repaired.marks[0].lineHint ?? 0));
  assertEquals(repaired.marks[0].label, "grammar");
});

test("stub -- takes labels from the first list of label entries only", async () => {
  const prompt = [PROMPT, "- selectedText: A misquote\n  comment: Not there."].join("\n\n");

  const { marks } = await answer(MarkProposals, prompt);

  assertEquals(
    marks.map(({ label }) => label),
    ["grammar", "structure"],
  );
});

test("stub -- quotes different lines for different labels", async () => {
  const essay = numberLines(
    Array.from({ length: 30 }, (_, index) => `Line ${index + 1} of prose.`).join("\n"),
  );
  const firstLine = async (labels: string) =>
    (await answer(MarkProposals, ["Mark it.", labels, essay].join("\n\n"))).marks[0].lineHint;

  const lines = new Set([
    await firstLine("- grammar: Grammar"),
    await firstLine("- structure: Flow"),
    await firstLine("- thesis: Argument\n- evidence: Support"),
  ]);

  assertEquals(lines.size, 3);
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

test("stub -- keeps its rules for a schema that went through JSON Schema, as in a run", async () => {
  const translated = fromJsonSchema(toJsonSchema(MarkProposals));
  assert(Result.isSuccess(translated));

  const { marks } = Schema.decodeUnknownSync(MarkProposals)(
    await answer(translated.success, PROMPT),
  );

  assertEquals(marks, (await answer(MarkProposals, PROMPT)).marks);
  assert(marks.every(quotesItsLine));
});

test("stub -- a repair answers one item per made-up quote the prompt repeats", async () => {
  const rejected = (n: number) =>
    `- selectedText: ghost span ${n}\n  context: |-\n${numberLines(ESSAY)}`;

  const one = await answer(MarkProposals, [LABELS, rejected(1)].join("\n\n"));
  const two = await answer(MarkProposals, [LABELS, rejected(1), rejected(2)].join("\n\n"));

  assertEquals([one.marks.length, two.marks.length], [1, 2]);
});

test("stub -- quotes different phrases of a line for different items", async () => {
  const line = "one two three four five six seven eight nine";
  const prompt = ["Mark it.", "- grammar: Grammar\n- tone: Tone", numberLines(line)].join("\n\n");

  const { marks } = await answer(MarkProposals, prompt);

  assertEquals(
    marks.map(({ selectedText }) => selectedText.split(" ").length),
    [5, 5],
  );
  assert(marks.every(({ selectedText }) => line.includes(selectedText)));
  assertEquals(new Set(marks.map(({ selectedText }) => selectedText)).size, 2);
});
