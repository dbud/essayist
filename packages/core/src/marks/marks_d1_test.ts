import { layer } from "@effect/vitest";
import { assertEquals, assertObjectMatch } from "@std/assert";
import { Effect } from "effect";

import { inOtherWorkspace, layerTestWorkspace, reviewedFile } from "#/reviews/testing.ts";

import { type MarkInput, Marks } from "./service.ts";

/** A run to store marks for; every mark needs one. */
const newRun = Effect.map(reviewedFile(), ({ run }) => run.id);

const input = (runId: string, fields: Partial<MarkInput> = {}): MarkInput => ({
  runId,
  selectedText: "quick brown",
  offset: 4,
  length: 11,
  beforeContext: "The ",
  afterContext: " fox",
  label: "grammar",
  comment: "a note",
  ...fields,
});

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("Marks -- stores a mark of a run", () =>
    Effect.gen(function* () {
      const runId = yield* newRun;
      const saved = yield* Marks.use((marks) => marks.save(input(runId)));
      const stored = yield* Marks.use((marks) => marks.listMarks(runId));
      assertEquals(stored, [saved]);
      assertObjectMatch(stored[0], { ...input(runId) });
    }),
  );

  it.effect("Marks -- saving a mark again returns the stored one, unless something differs", () =>
    Effect.gen(function* () {
      const marks = yield* Marks;
      const runId = yield* newRun;
      const first = yield* marks.save(input(runId));
      assertEquals(yield* marks.save(input(runId)), first);

      yield* marks.save(input(runId, { comment: "another note" }));
      yield* marks.save(input(runId, { label: "unstyled" }));
      assertEquals(
        (yield* marks.listMarks(runId)).map(({ label, comment }) => [label, comment]),
        [
          ["grammar", "a note"],
          ["grammar", "another note"],
          ["unstyled", "a note"],
        ],
      );
    }),
  );

  it.effect("Marks -- the marks of a run in another workspace read as none", () =>
    Effect.gen(function* () {
      const runId = yield* newRun;
      yield* Marks.use((marks) => marks.save(input(runId)));
      assertEquals(
        (yield* inOtherWorkspace(Marks.use((marks) => marks.listMarks(runId)))).length,
        0,
      );
      assertEquals((yield* Marks.use((marks) => marks.listMarks(runId))).length, 1);
    }),
  );
});
