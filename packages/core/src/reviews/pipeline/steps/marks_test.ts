import { assert, assertEquals, assertInstanceOf, assertObjectMatch } from "@std/assert";
import { Effect, Result, Schema } from "effect";
import { test } from "vitest";

import { Files } from "#/files/service.ts";
import { FileMissingError } from "#/files/types.ts";
import { type Artifact, encodeArtifact } from "#/flow/artifact.ts";
import { inputsOf } from "#/flow/inputs.ts";
import { isSkipped, skip } from "#/flow/step.ts";
import { Marks } from "#/marks/service.ts";
import { reviewedFile, runInWorkspace } from "#/reviews/testing.ts";

import { type CommitEvent, placeMarks, marksCommitStep, MarkProposals } from "./marks.ts";
import type { ReviewPin } from "./source.ts";

/** The pin of a file under review. */
const pinOn = (content: string) =>
  reviewedFile(content).pipe(
    Effect.map(({ file, version, run }): ReviewPin => ({
      fileId: file.id,
      versionId: version.id,
      runId: run.id,
    })),
  );

const LABELS = ["grammar"];

test("placeMarks -- places marks on the reviewed version, with their label", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello brave world");
      yield* Files.use((files) => files.writeAt("essay.md", "a newer version"));

      const outcome = yield* placeMarks(
        [{ selectedText: "brave", comment: "Adjective earns its place.", label: "grammar" }],
        { pin, labels: LABELS },
      );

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
      const { placed, rejected } = yield* placeMarks(
        [{ selectedText: "brave", comment: "ghost span", label: "grammar" }],
        { pin, labels: LABELS },
      );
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

      const { rejected } = yield* placeMarks(
        [
          { selectedText: "lime 10", comment: "near", label: "grammar", lineHint: 10 },
          { selectedText: "lime", comment: "no hint", label: "grammar" },
        ],
        { pin, labels: LABELS },
      );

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
      const { rejected } = yield* placeMarks(
        [{ selectedText: "hello", comment: "wrong label", label: "tone" }],
        { pin, labels: LABELS },
      );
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
        placeMarks([{ selectedText: "hello", comment: "a note", label: "grammar" }], {
          pin: { ...pin, versionId: "nope" },
          labels: LABELS,
        }),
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

const runCommit = (pin: ReviewPin, inputs: readonly Artifact[]) =>
  Effect.gen(function* () {
    const events: CommitEvent[] = [];
    const output = yield* marksCommitStep.run(
      { pin, fields: { labels: ["grammar"] } },
      {
        inputs: inputsOf(inputs),
        emit: (event) => Effect.sync(() => void events.push(event)),
        artifact: (artifactType, data) => encodeArtifact(artifactType, data, "mechanics.commit"),
      },
    );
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
