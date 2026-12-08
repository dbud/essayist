import { assert, assertEquals, assertInstanceOf, assertObjectMatch } from "@std/assert";
import { Effect, Exit, Result, Schema } from "effect";
import { test } from "vitest";

import { Files } from "#/files/service.ts";
import { FileMissingError } from "#/files/types.ts";
import { type Artifact, encodeArtifact } from "#/flow/artifact.ts";
import { inputsOf } from "#/flow/inputs.ts";
import { isSkipped, skip } from "#/flow/step.ts";
import { Marks } from "#/marks/service.ts";
import type { PassDocument } from "#/reviews/pass/document.ts";
import { constant } from "#/reviews/pipeline/bindings.ts";
import { ReviewPin } from "#/reviews/pipeline/pin.ts";
import { reviewedFile, runInWorkspace } from "#/reviews/testing.ts";

import {
  type CommitEvent,
  type MarkProposal,
  MarkProposals,
  marksCommitStep,
  marksOutput,
  placeMarks,
} from "./marks.ts";
import { fieldsOf } from "./types.ts";

/** The pin of a file under review. */
const pinOn = (content: string) =>
  reviewedFile(content).pipe(
    Effect.map(({ file, version, run }): Pin => ({
      fileId: file.id,
      versionId: version.id,
      runId: run.id,
    })),
  );

type Pin = typeof ReviewPin.Service;

const LABELS = ["grammar"];

const place = (pin: Pin, proposals: readonly MarkProposal[]) =>
  placeMarks(proposals, LABELS).pipe(Effect.provideService(ReviewPin, pin));

test("placeMarks -- places marks on the reviewed version, with their label", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello brave world");
      yield* Files.use((files) => files.writeAt("essay.md", "a newer version"));

      const outcome = yield* place(pin, [
        { selectedText: "brave", comment: "Adjective earns its place.", label: "grammar" },
      ]);

      const [mark] = yield* Marks.use((marks) => marks.ofRun(pin.runId));
      assertEquals(outcome, {
        placed: [
          {
            selectedText: "brave",
            comment: "Adjective earns its place.",
            label: "grammar",
            markId: mark.id,
          },
        ],
        rejected: [],
      });
      assertEquals([mark.offset, mark.label], [6, "grammar"]);
    }),
  );
});

test("placeMarks -- text that is not found keeps its reason", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const { placed, rejected } = yield* place(pin, [
        { selectedText: "brave", comment: "ghost span", label: "grammar" },
      ]);
      assertEquals(placed, []);
      assertObjectMatch(rejected[0], { reason: "selected text not found" });
    }),
  );
});

test("placeMarks -- text not found near a hint gets the numbered lines around it", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const lines = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`);
      const pin = yield* pinOn(lines.join("\n"));

      const { rejected } = yield* place(pin, [
        { selectedText: "lime 10", comment: "near", label: "grammar", lineHint: 10 },
        { selectedText: "lime", comment: "no hint", label: "grammar" },
      ]);

      assertEquals(
        rejected[0].context,
        lines
          .slice(4, 15)
          .map((line, index) => `${String(index + 5).padStart(6)}: ${line}`)
          .join("\n"),
      );
      assertEquals("context" in rejected[1], false);
    }),
  );
});

test("placeMarks -- rejects labels outside those of the step", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const { rejected } = yield* place(pin, [
        { selectedText: "hello", comment: "wrong label", label: "tone" },
      ]);
      assertObjectMatch(rejected[0], {
        reason: 'label "tone" is not allowed; use one of: grammar',
      });
      assertEquals(yield* Marks.use((marks) => marks.ofRun(pin.runId)), []);
    }),
  );
});

test("placeMarks -- a missing version fails the step", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const error = yield* Effect.flip(
        place({ ...pin, versionId: "nope" }, [
          { selectedText: "hello", comment: "a note", label: "grammar" },
        ]),
      );
      assertInstanceOf(error, FileMissingError);
    }),
  );
});

test("placeMarks -- every mark carries a label", () => {
  // A mark with no label would skip the label check, so the schema requires one.
  const parsed = Schema.decodeUnknownResult(MarkProposals)({
    marks: [{ selectedText: "hello", comment: "no label" }],
  });

  assertEquals(Result.isFailure(parsed), true);
});

const runCommit = (pin: Pin, inputs: readonly Artifact[]) =>
  Effect.gen(function* () {
    const events: CommitEvent[] = [];
    const output = yield* marksCommitStep
      .run(
        { labels: ["grammar"] },
        {
          inputs: inputsOf(inputs),
          emit: (event) => Effect.sync(() => void events.push(event)),
          artifact: (artifactType, data) => encodeArtifact(artifactType, data, "mechanics.commit"),
        },
      )
      .pipe(Effect.provideService(ReviewPin, pin));
    return { output, events };
  });

test("marksCommitStep -- writes the placed and the rejected marks, each as a list", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const proposed: Artifact = {
        type: "marks.proposed",
        data: {
          marks: [
            { selectedText: "hello", comment: "placed", label: "grammar" },
            { selectedText: "brave", comment: "not found", label: "grammar" },
          ],
        },
        producedBy: "mechanics.call",
      };

      const { output, events } = yield* runCommit(pin, [proposed]);

      assert(!isSkipped(output));
      assertEquals(
        output.map(({ type, data }) => [type, Array.isArray(data) ? data.length : null]),
        [
          ["marks", 1],
          ["marks.rejected", 1],
        ],
      );
      assertEquals(
        events.map((event) => [event.placed.length, event.rejected.length]),
        [[1, 1]],
      );
    }),
  );
});

test("marksCommitStep -- writes empty lists when nothing was proposed", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const proposed: Artifact = {
        type: "marks.proposed",
        data: { marks: [] },
        producedBy: "mechanics.call",
      };

      const { output } = yield* runCommit(pin, [proposed]);

      assert(!isSkipped(output));
      assertEquals(
        output.map(({ type, data }) => [type, data]),
        [
          ["marks", []],
          ["marks.rejected", []],
        ],
      );
    }),
  );
});

test("marksCommitStep -- skips when the node before it wrote no proposals", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const { output, events } = yield* runCommit(yield* pinOn("hello world"), []);

      assertEquals(output, skip("nothing proposed"));
      assertEquals(events, []);
    }),
  );
});

const pass: PassDocument = {
  name: "Pass",
  models: ["m/a"],
  result: "summary",
  labels: { grammar: "Grammar, mechanics, usage", tone: "Voice and register" },
  steps: {},
};

const decodeFields = Schema.decodeUnknownExit(fieldsOf(marksOutput));

test("marksOutput -- takes a non-empty list of labels", () => {
  assert(Exit.isSuccess(decodeFields({ labels: ["grammar"] })));
  assert(Exit.isFailure(decodeFields({ labels: [] })));
});

test("marksOutput -- reports labels missing from the pass", () => {
  assertEquals(marksOutput.check?.({ labels: ["grammar", "style", "voice"] }, pass), [
    "unknown labels: style, voice",
  ]);
  assertEquals(marksOutput.check?.({ labels: ["tone"] }, pass), []);
});

test("marksOutput -- gives the prompt its labels with their descriptions", () => {
  assertEquals(marksOutput.bindings?.({ labels: ["tone", "grammar"] }, pass), {
    labels: constant("- tone: Voice and register\n- grammar: Grammar, mechanics, usage"),
  });
});
