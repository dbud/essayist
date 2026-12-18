import { it } from "@effect/vitest";
import { assert, assertEquals } from "@std/assert";
import { Effect, Fiber, Result, Schema } from "effect";
import { TestClock } from "effect/testing";

import { fromJsonSchema, toJsonSchema } from "#/json_schema.ts";
import { MarkProposals } from "#/reviews/outputs/marks.ts";
import { Summary } from "#/reviews/outputs/summary.ts";
import { IndexedText } from "#/text/indexed.ts";

import type { ModelCallRecord } from "./service.ts";
import { createStubModelClient, type StubModelOptions } from "./stub.ts";

const ESSAY = [
  "# On Writing Roughly",
  "",
  "A first draft is permission to be bad.",
  "Revision is where the writing actually happens.",
  "Read the finished piece aloud before you keep it.",
].join("\n");

const numbered = (text: string, range?: { from: number; to: number }) =>
  new IndexedText(text).lines.numbered(range);

const LABELS = "- grammar: Grammar, mechanics, usage\n- structure: Organization and flow";

const PROMPT = ["Mark it.", LABELS, numbered(ESSAY)].join("\n\n");

const essayLines = ESSAY.split("\n");

/** Whether a mark quotes a phrase of the essay line its hint names. */
const quotesItsLine = ({ selectedText, line }: { selectedText: string; line?: number }) =>
  line !== undefined && essayLines[line - 1].includes(selectedText);

const answer = <A>(
  schema: Schema.Codec<A, Schema.Json>,
  prompt: string,
  options?: StubModelOptions,
) =>
  createStubModelClient(options).callModelStructured(
    { system: "", prompt, models: ["stub"] },
    schema,
  );

it.effect(
  "stub -- quotes prose lines of the prompt, with their numbers and the listed labels",
  () =>
    Effect.gen(function* () {
      const { marks } = yield* answer(MarkProposals, PROMPT);

      assertEquals(marks.length, 2);
      assert(marks.every(quotesItsLine));
      assert(marks.every(({ line }) => line !== undefined && line >= 3));
      assertEquals(new Set(marks.map(({ line }) => line)).size, 2);
      assertEquals(
        marks.map(({ label }) => label),
        ["grammar", "structure"],
      );
      assertEquals(
        marks.map(({ comment }) => comment),
        marks.map(({ selectedText, line }) => `Stub note on line ${line}: "${selectedText}"`),
      );
    }),
);

it.effect(
  "stub -- makes up the first quotes, and quotes real lines once the prompt repeats one",
  () =>
    Effect.gen(function* () {
      const first = yield* answer(MarkProposals, PROMPT, { faultyProposals: 1 });
      assertEquals(first.marks[0].selectedText, "ghost span 1");
      assert(quotesItsLine(first.marks[1]));

      const repair = [
        "Repair these.",
        LABELS,
        `- selectedText: ghost span 1\n  context: |-\n${numbered(ESSAY, { from: 4, to: 5 })}`,
      ].join("\n\n");
      const repaired = yield* answer(MarkProposals, repair, { faultyProposals: 1 });
      assertEquals(repaired.marks.length, 1);
      assert(quotesItsLine(repaired.marks[0]));
      assert([4, 5].includes(repaired.marks[0].line ?? 0));
      assertEquals(repaired.marks[0].label, "grammar");
    }),
);

it.effect("stub -- takes labels from the first list of label entries only", () =>
  Effect.gen(function* () {
    const prompt = [PROMPT, "- selectedText: A misquote\n  comment: Not there."].join("\n\n");

    const { marks } = yield* answer(MarkProposals, prompt);

    assertEquals(
      marks.map(({ label }) => label),
      ["grammar", "structure"],
    );
  }),
);

it.effect("stub -- quotes different lines for different labels", () =>
  Effect.gen(function* () {
    const essay = numbered(
      Array.from({ length: 30 }, (_, index) => `Line ${index + 1} of prose.`).join("\n"),
    );
    const firstLine = (labels: string) =>
      Effect.map(
        answer(MarkProposals, ["Mark it.", labels, essay].join("\n\n")),
        ({ marks }) => marks[0].line,
      );

    const lines = new Set([
      yield* firstLine("- grammar: Grammar"),
      yield* firstLine("- structure: Flow"),
      yield* firstLine("- thesis: Argument\n- evidence: Support"),
    ]);

    assertEquals(lines.size, 3);
  }),
);

it.effect("stub -- answers any schema from its shape", () =>
  Effect.gen(function* () {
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

    assertEquals(yield* answer(analysis.success, PROMPT), {
      thesis: "Stub thesis.",
      outline: [
        { first_line: 1, gist: "Stub gist." },
        { first_line: 1, gist: "Stub gist." },
      ],
    });
    assertEquals(yield* answer(Summary, PROMPT), { summary: "Stub summary." });
  }),
);

it.effect("stub -- reports the delay as the call duration", () =>
  Effect.gen(function* () {
    const calls: ModelCallRecord[] = [];
    const fiber = yield* Effect.forkChild(
      createStubModelClient({ delayMs: 5 }).callModelStructured(
        { system: "", prompt: PROMPT, models: ["stub"] },
        MarkProposals,
        {
          onModelCall: (call) => Effect.sync(() => void calls.push(call)),
        },
      ),
    );
    yield* TestClock.adjust(5);
    yield* Fiber.join(fiber);

    assertEquals(calls, [{ model: "stub", durationMs: 5 }]);
  }),
);

it.effect("stub -- keeps its rules for a schema that went through JSON Schema, as in a run", () =>
  Effect.gen(function* () {
    const translated = fromJsonSchema(toJsonSchema(MarkProposals));
    assert(Result.isSuccess(translated));

    const { marks } = Schema.decodeUnknownSync(MarkProposals)(
      yield* answer(translated.success, PROMPT),
    );

    assertEquals(marks, (yield* answer(MarkProposals, PROMPT)).marks);
    assert(marks.every(quotesItsLine));
  }),
);

it.effect("stub -- a repair answers one item per made-up quote the prompt repeats", () =>
  Effect.gen(function* () {
    const rejected = (n: number) =>
      `- selectedText: ghost span ${n}\n  context: |-\n${numbered(ESSAY)}`;

    const one = yield* answer(MarkProposals, [LABELS, rejected(1)].join("\n\n"));
    const two = yield* answer(MarkProposals, [LABELS, rejected(1), rejected(2)].join("\n\n"));

    assertEquals([one.marks.length, two.marks.length], [1, 2]);
  }),
);

it.effect("stub -- quotes different phrases of a line for different items", () =>
  Effect.gen(function* () {
    const line = "one two three four five six seven eight nine";
    const prompt = ["Mark it.", "- grammar: Grammar\n- tone: Tone", numbered(line)].join("\n\n");

    const { marks } = yield* answer(MarkProposals, prompt);

    assertEquals(
      marks.map(({ selectedText }) => selectedText.split(" ").length),
      [5, 5],
    );
    assert(marks.every(({ selectedText }) => line.includes(selectedText)));
    assertEquals(new Set(marks.map(({ selectedText }) => selectedText)).size, 2);
  }),
);
