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

import { type AppliedEvent, applyProposedMarks, marksCommitStep, ProposedMarks } from "./mark.ts";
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

test("applyProposedMarks -- places marks on the reviewed version, with their label", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello brave world");
      yield* Files.use((files) => files.writeAt("essay.md", "a newer version"));

      const attempts = yield* applyProposedMarks(
        [{ selectedText: "brave", comment: "Adjective earns its place.", label: "grammar" }],
        { pin, labels: LABELS },
      );

      const [mark] = yield* Marks.use((marks) => marks.ofRun(pin.runId));
      assertEquals(attempts, [
        {
          selectedText: "brave",
          comment: "Adjective earns its place.",
          label: "grammar",
          status: "placed",
          markId: mark.id,
        },
      ]);
      assertEquals([mark.offset, mark.label], [6, "grammar"]);
    }),
  );
});

test("applyProposedMarks -- text that is not found keeps its reason", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const attempts = yield* applyProposedMarks(
        [{ selectedText: "brave", comment: "ghost span", label: "grammar" }],
        { pin, labels: LABELS },
      );
      assertObjectMatch(attempts[0], { status: "rejected", reason: "selected text not found" });
    }),
  );
});

test("applyProposedMarks -- rejects labels outside those of the step", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const attempts = yield* applyProposedMarks(
        [{ selectedText: "hello", comment: "wrong label", label: "tone" }],
        { pin, labels: LABELS },
      );
      assertObjectMatch(attempts[0], {
        status: "rejected",
        reason: 'label "tone" is not allowed; use one of: grammar',
      });
      assertEquals(yield* Marks.use((marks) => marks.ofRun(pin.runId)), []);
    }),
  );
});

test("applyProposedMarks -- a missing version fails the step", async () => {
  await runInWorkspace(() =>
    Effect.gen(function* () {
      const pin = yield* pinOn("hello world");
      const error = yield* Effect.flip(
        applyProposedMarks([{ selectedText: "hello", comment: "a note", label: "grammar" }], {
          pin: { ...pin, versionId: "nope" },
          labels: LABELS,
        }),
      );
      assertInstanceOf(error, FileMissingError);
    }),
  );
});

test("applyProposedMarks -- every mark carries a label", () => {
  // A mark with no label would skip the label check, so the schema requires one.
  const parsed = Schema.decodeUnknownResult(ProposedMarks)({
    marks: [{ selectedText: "hello", comment: "no label" }],
  });

  assertEquals(Result.isFailure(parsed), true);
});

const runCommit = (pin: ReviewPin, inputs: readonly Artifact[]) =>
  Effect.gen(function* () {
    const events: AppliedEvent[] = [];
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
        events.map((event) => event.attempts.map((attempt) => attempt.status)),
        [["placed", "rejected"]],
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
