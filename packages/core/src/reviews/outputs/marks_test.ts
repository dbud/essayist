import { layer, test } from "@effect/vitest";
import { assert, assertEquals, assertInstanceOf, assertObjectMatch } from "@std/assert";
import { Effect, Exit, Result, Schema } from "effect";

import { Files } from "#/files/service.ts";
import { FileMissingError } from "#/files/types.ts";
import { type Artifact, encodeArtifact } from "#/flow/artifact.ts";
import { artifactsOf } from "#/flow/artifacts.ts";
import { isSkipped, skip } from "#/flow/step.ts";
import { Marks } from "#/marks/service.ts";
import { ReviewPin } from "#/reviews/drive/pin.ts";
import { constant } from "#/reviews/pass/bindings.ts";
import { layerTestWorkspace, reviewedFile } from "#/reviews/testing.ts";

import {
  type MarkProposal,
  MarkProposals,
  marksOutput,
  committedMarks,
  marksCommit,
  placeMarks,
} from "./marks.ts";
import { fieldsOf, type PassContext } from "./types.ts";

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

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("placeMarks -- places marks on the reviewed version, with their label and line", () =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello\nbrave world");
      yield* Files.use((files) => files.writeAt("essay.md", "a newer version"));

      const outcome = yield* place(pin, [
        { selectedText: "brave", comment: "Adjective earns its place.", label: "grammar" },
      ]);

      const [mark] = yield* Marks.use((marks) => marks.listMarks(pin.runId));
      assertEquals(outcome, {
        placed: [
          {
            selectedText: "brave",
            comment: "Adjective earns its place.",
            label: "grammar",
            line: 2,
          },
        ],
        rejected: [],
      });
      assertEquals([mark.offset, mark.label], [6, "grammar"]);
    }),
  );

  it.effect("placeMarks -- text that is not found keeps its reason", () =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const { placed, rejected } = yield* place(pin, [
        { selectedText: "brave", comment: "ghost span", label: "grammar" },
      ]);
      assertEquals(placed, []);
      assertObjectMatch(rejected[0], { reason: "selected text not found" });
    }),
  );

  it.effect("placeMarks -- text not found near its line gets the numbered lines around it", () =>
    Effect.gen(function* () {
      const lines = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`);
      const pin = yield* pinOn(lines.join("\n"));

      const { rejected } = yield* place(pin, [
        { selectedText: "lime 10", comment: "near", label: "grammar", line: 10 },
        { selectedText: "lime", comment: "no line", label: "grammar" },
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

  it.effect("placeMarks -- rejects an empty selection", () =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const { rejected } = yield* place(pin, [
        { selectedText: "", comment: "nothing", label: "grammar" },
        { selectedText: "  ", comment: "spaces", label: "grammar" },
      ]);
      assertEquals(
        rejected.map(({ reason }) => reason),
        ["selected text is empty", "selected text is empty"],
      );
      assertEquals(yield* Marks.use((marks) => marks.listMarks(pin.runId)), []);
    }),
  );

  it.effect("placeMarks -- rejects labels outside those of the step", () =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const { rejected } = yield* place(pin, [
        { selectedText: "hello", comment: "wrong label", label: "tone" },
      ]);
      assertObjectMatch(rejected[0], {
        reason: 'label "tone" is not allowed; use one of: grammar',
      });
      assertEquals(yield* Marks.use((marks) => marks.listMarks(pin.runId)), []);
    }),
  );

  it.effect("placeMarks -- a missing version fails the step", () =>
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
    return yield* marksCommit.step
      .run(
        { labels: ["grammar"] },
        {
          inputs: artifactsOf(inputs),
          emit: () => Effect.void,
          artifact: (artifactType, data) => encodeArtifact(artifactType, data, "mechanics.commit"),
        },
      )
      .pipe(Effect.provideService(ReviewPin, pin));
  });

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("marksCommit -- writes the placed and the rejected marks, each as a list", () =>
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

      const output = yield* runCommit(pin, [proposed]);

      assert(!isSkipped(output));
      assertEquals(
        output.map(({ type, data }) => [type, Array.isArray(data) ? data.length : null]),
        [
          ["marks", 1],
          ["marks.rejected", 1],
        ],
      );
      assertEquals(Result.getOrThrow(committedMarks(output)), {
        placed: [{ selectedText: "hello", comment: "placed", label: "grammar", line: 1 }],
        rejected: [
          {
            selectedText: "brave",
            comment: "not found",
            label: "grammar",
            reason: "selected text not found",
          },
        ],
      });
    }),
  );

  it.effect("marksCommit -- writes empty lists when nothing was proposed", () =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const proposed: Artifact = {
        type: "marks.proposed",
        data: { marks: [] },
        producedBy: "mechanics.call",
      };

      const output = yield* runCommit(pin, [proposed]);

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

  it.effect("marksCommit -- skips when the node before it wrote no proposals", () =>
    Effect.gen(function* () {
      const output = yield* runCommit(yield* pinOn("hello world"), []);

      assertEquals(output, skip("nothing proposed"));
    }),
  );
});

const pass: PassContext = {
  labels: { grammar: "Grammar, mechanics, usage", tone: "Voice and register" },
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
