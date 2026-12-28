import { layer } from "@effect/vitest";
import { assert, assertEquals, assertInstanceOf } from "@std/assert";
import { Effect, Option, Result } from "effect";

import { inOtherWorkspace, layerTestWorkspace } from "#/reviews/testing.ts";
import { Workspaces } from "#/workspace/service.ts";
import { WorkspaceId } from "#/workspace/WorkspaceId.ts";

import { Files } from "./service.ts";
import {
  DraftStaleError,
  FileExistsError,
  FileMissingError,
  FilePathError,
  FileTooLargeError,
  MAX_DOCUMENT_BYTES,
} from "./types.ts";

/** The id of the user who owns the current workspace. */
const currentOwnerId = Effect.gen(function* () {
  const { wsId } = yield* WorkspaceId;
  const [owner] = yield* Workspaces.use((workspaces) => workspaces.listMembers(wsId));
  return owner.userId;
});

const failure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.result(effect).pipe(
    Effect.map((outcome) => (Result.isFailure(outcome) ? outcome.failure : undefined)),
  );

layer(layerTestWorkspace, { buildPerTest: true })((it) => {
  it.effect("Files -- create, find by path and id, list and read", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "first draft");
      assertEquals(version.seq, 1);
      assertEquals((yield* files.getFileAt("essay.md")).id, file.id);
      assertEquals((yield* files.getFile(file.id)).path, "essay.md");

      yield* files.createAt("notes/a.md", "a");
      const listed = yield* files.listFiles();
      assertEquals(
        listed.map((entry) => entry.file.path),
        ["essay.md", "notes/a.md"],
      );

      const snapshot = yield* files.read(file.id);
      assertEquals(snapshot.content, "first draft");
      assertEquals(snapshot.id, version.id);
    }),
  );

  it.effect("Files -- an entry previews the draft of its file, or the latest version", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "# Walking\n\nI walk.");
      const [saved] = yield* files.listFiles();
      assertEquals(saved.preview, { title: "Walking", opening: "I walk." });
      assertEquals(saved.editedAt, version.createdAt);

      const draft = yield* files.writeDraftContent(file.id, version.id, "# Running\n\nI run.");
      const [edited] = yield* files.listFiles();
      assertEquals(edited.preview, { title: "Running", opening: "I run." });
      assertEquals(edited.editedAt, draft.updatedAt);
      assertEquals(yield* files.getEntry(file.id), edited);
      assertInstanceOf(yield* failure(files.getEntry("missing")), FileMissingError);

      yield* files.promoteDraft(file.id);
      const [promoted] = yield* files.listFiles();
      assertEquals(promoted.preview, { title: "Running", opening: "I run." });
      assertEquals(promoted.editedAt, promoted.latest.createdAt);
    }),
  );

  it.effect("Files -- a taken path cannot be created again", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      yield* files.createAt("essay.md", "one");
      assertInstanceOf(yield* failure(files.createAt("essay.md", "two")), FileExistsError);
    }),
  );

  it.effect("Files -- a removed file reads as missing and frees its path", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const ownerId = yield* currentOwnerId;
      const { file } = yield* files.createAt("essay.md", "one");
      yield* files.createAt("notes.md", "two");
      assertInstanceOf(
        yield* failure(inOtherWorkspace(files.remove(file.id, ownerId))),
        FileMissingError,
      );
      yield* files.remove(file.id, ownerId);

      assertInstanceOf(yield* failure(files.getFile(file.id)), FileMissingError);
      assertInstanceOf(yield* failure(files.getFileAt("essay.md")), FileMissingError);
      assertInstanceOf(yield* failure(files.read(file.id)), FileMissingError);
      assertInstanceOf(yield* failure(files.listVersions(file.id)), FileMissingError);
      assertEquals(
        (yield* files.listFiles()).map((entry) => entry.file.path),
        ["notes.md"],
      );
      assertInstanceOf(yield* failure(files.remove(file.id, ownerId)), FileMissingError);

      const { file: again } = yield* files.createAt("essay.md", "fresh");
      assert(again.id !== file.id);
      assertEquals((yield* files.read(again.id)).content, "fresh");
    }),
  );

  it.effect("Files -- a renamed file keeps its id and versions at the new path", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const ownerId = yield* currentOwnerId;
      const { file, version } = yield* files.createAt("essay.md", "one");
      const removed = yield* files.createAt("old.md", "gone");
      yield* files.remove(removed.file.id, ownerId);
      yield* files.createAt("notes.md", "two");

      const moved = yield* files.rename(file.id, "drafts/essay.md");
      assertEquals([moved.id, moved.path], [file.id, "drafts/essay.md"]);
      assertEquals((yield* files.getFileAt("drafts/essay.md")).id, file.id);
      assertInstanceOf(yield* failure(files.getFileAt("essay.md")), FileMissingError);
      assertEquals((yield* files.read(file.id)).id, version.id);
      assertEquals((yield* files.rename(file.id, "drafts/essay.md")).path, "drafts/essay.md");

      assertInstanceOf(yield* failure(files.rename(file.id, "notes.md")), FileExistsError);
      assertEquals((yield* files.rename(file.id, "old.md")).path, "old.md");
      assertInstanceOf(yield* failure(files.rename(file.id, "a/../b.md")), FilePathError);
      assertInstanceOf(yield* failure(files.rename("nope", "x.md")), FileMissingError);
      assertInstanceOf(
        yield* failure(inOtherWorkspace(files.rename(file.id, "x.md"))),
        FileMissingError,
      );
    }),
  );

  it.effect("Files -- a path with an empty, . or .. segment is refused", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      for (const path of ["", "/essay.md", "notes/", "a//b.md", "./a.md", "notes/../a.md", ".."]) {
        assertInstanceOf(yield* failure(files.createAt(path, "text")), FilePathError);
        assertInstanceOf(yield* failure(files.writeAt(path, "text")), FilePathError);
      }
      // a dot inside a name is fine
      yield* files.createAt("notes/.hidden.md", "text");
      yield* files.writeAt("a..b.md", "text");
    }),
  );

  it.effect("Files -- a file created with an id keeps it", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file } = yield* files.createAt("essay.md", "one", "chosen-id");
      assertEquals(file.id, "chosen-id");
      assertEquals((yield* files.getFile("chosen-id")).path, "essay.md");
      // a repeated create, such as a retried request, finds the path taken
      assertInstanceOf(
        yield* failure(files.createAt("essay.md", "one", "chosen-id")),
        FileExistsError,
      );
    }),
  );

  it.effect("Files -- missing files and versions", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      assertInstanceOf(yield* failure(files.getFileAt("nope.md")), FileMissingError);
      assertInstanceOf(yield* failure(files.getFile("nope")), FileMissingError);
      assertInstanceOf(yield* failure(files.read("nope")), FileMissingError);
      const { file } = yield* files.createAt("essay.md", "one");
      assertInstanceOf(yield* failure(files.read(file.id, "nope")), FileMissingError);
    }),
  );

  it.effect("Files -- writeAt adds numbered versions to an existing file", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version: first } = yield* files.createAt("essay.md", "one");
      const { version: second } = yield* files.writeAt("essay.md", "two");
      const { version: third } = yield* files.writeAt("essay.md", "three");
      assertEquals([second.seq, third.seq], [2, 3]);
      assertEquals(
        (yield* files.listVersions(file.id)).map((version) => version.id),
        [first.id, second.id, third.id],
      );
      assertEquals((yield* files.read(file.id)).content, "three");
      assertEquals((yield* files.read(file.id, first.id)).content, "one");
      assertEquals(
        (yield* files.listFiles()).map(({ latest }) => latest.id),
        [third.id],
      );
    }),
  );

  it.effect("Files -- writeAt of the latest content adds no version but deletes the draft", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version: first } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraftContent(file.id, first.id, "one, edited");

      const unchanged = yield* files.writeAt("essay.md", "one");
      assertEquals(unchanged, { file, version: first, created: false });
      assertEquals(yield* files.readDraft(file.id), Option.none());

      // content of an older version counts as a change
      yield* files.writeAt("essay.md", "two");
      const restored = yield* files.writeAt("essay.md", "one");
      assertEquals(restored.version.seq, 3);
    }),
  );

  it.effect("Files -- concurrent writeAt of the same content adds a single version", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file } = yield* files.createAt("essay.md", "one");
      const written = yield* Effect.all(
        ["two", "two", "two"].map((content) => files.writeAt("essay.md", content)),
        { concurrency: "unbounded" },
      );
      assertEquals(new Set(written.map(({ version }) => version.id)).size, 1);
      assertEquals((yield* files.listVersions(file.id)).length, 2);
    }),
  );

  it.effect("Files -- concurrent writeAt to an existing file gets consecutive versions", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      yield* files.createAt("essay.md", "zero");
      const written = yield* Effect.all(
        ["a", "b", "c"].map((content) => files.writeAt("essay.md", content)),
        { concurrency: "unbounded" },
      );
      assertEquals(
        written.map(({ version }) => version.seq).toSorted((a, b) => a - b),
        [2, 3, 4],
      );
    }),
  );

  it.effect("Files -- content over the cap is refused", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const big = "x".repeat(MAX_DOCUMENT_BYTES + 1);
      assertInstanceOf(yield* failure(files.createAt("big.md", big)), FileTooLargeError);
      const { file, version } = yield* files.createAt("essay.md", "small");
      assertInstanceOf(yield* failure(files.writeAt("essay.md", big)), FileTooLargeError);
      assertInstanceOf(
        yield* failure(files.writeDraftContent(file.id, version.id, big)),
        FileTooLargeError,
      );
    }),
  );

  it.effect("Files -- a draft is promoted into a version and cleared", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      assertEquals(yield* files.promoteDraft(file.id), { version, promoted: false });

      yield* files.writeDraftContent(file.id, version.id, "one, edited");
      const draft = yield* files.readDraft(file.id);
      assertEquals(
        Option.map(draft, (d) => d.content),
        Option.some("one, edited"),
      );

      const promoted = yield* files.promoteDraft(file.id);
      assertEquals(promoted.promoted, true);
      assertEquals(promoted.version.seq, 2);
      assertEquals((yield* files.read(file.id)).content, "one, edited");
      assertEquals(yield* files.readDraft(file.id), Option.none());
    }),
  );

  it.effect("Files -- saving a version clears the draft", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraftContent(file.id, version.id, "draft");
      yield* files.writeAt("essay.md", "two");
      assertEquals(yield* files.readDraft(file.id), Option.none());
    }),
  );

  it.effect("Files -- a draft equal to the latest version is cleared without a new version", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraftContent(file.id, version.id, "one, edited");
      yield* files.writeDraftContent(file.id, version.id, "one");

      assertEquals(yield* files.promoteDraft(file.id), { version, promoted: false });
      assertEquals(yield* files.readDraft(file.id), Option.none());
      assertEquals((yield* files.listVersions(file.id)).length, 1);
    }),
  );

  it.effect("Files -- a draft starts as a copy of the latest version, edit by edit", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const brief = { genre: "op-ed" };
      const essay = yield* files.writeAt("essay.md", "one", brief);
      const notes = yield* files.writeAt("notes.md", "two", brief);

      const contentFirst = yield* files.writeDraftContent(
        essay.file.id,
        essay.version.id,
        "edited",
      );
      assertEquals(contentFirst.brief, brief);
      const briefFirst = yield* files.writeDraftBrief(notes.file.id, notes.version.id, {
        genre: "op-ed",
        wants: "the ending",
      });
      assertEquals(briefFirst.content, "two");

      const both = yield* files.writeDraftContent(notes.file.id, notes.version.id, "two, edited");
      assertEquals(
        [both.content, both.brief],
        ["two, edited", { genre: "op-ed", wants: "the ending" }],
      );
    }),
  );

  it.effect("Files -- a new brief on the same text is a new version", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      assertEquals((yield* files.read(file.id)).brief, {});

      yield* files.writeDraftBrief(file.id, version.id, { stage: "rough draft" });
      const promoted = yield* files.promoteDraft(file.id);
      assertEquals(promoted.promoted, true);
      const latest = yield* files.read(file.id);
      assertEquals([latest.content, latest.brief], ["one", { stage: "rough draft" }]);
    }),
  );

  it.effect("Files -- a save keeps the brief of the latest version unless given one", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      yield* files.writeAt("essay.md", "one", { audience: "students" });
      yield* files.writeAt("essay.md", "two");
      assertEquals((yield* files.read((yield* files.getFileAt("essay.md")).id)).brief, {
        audience: "students",
      });

      const unchanged = yield* files.writeAt("essay.md", "two", { audience: "students" });
      assertEquals(unchanged.version.seq, 2);
      const changed = yield* files.writeAt("essay.md", "two", { audience: "teachers" });
      assertEquals(changed.version.seq, 3);
    }),
  );

  it.effect("Files -- a file of another workspace reads as missing", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file } = yield* files.createAt("essay.md", "alpha beta");
      assertInstanceOf(yield* inOtherWorkspace(failure(files.read(file.id))), FileMissingError);
      assertInstanceOf(
        yield* inOtherWorkspace(failure(files.listVersions(file.id))),
        FileMissingError,
      );
      assertInstanceOf(
        yield* inOtherWorkspace(failure(files.getFileAt("essay.md"))),
        FileMissingError,
      );
      assertInstanceOf(yield* inOtherWorkspace(failure(files.getFile(file.id))), FileMissingError);
    }),
  );

  it.effect("Files -- after a save there is no draft left to promote", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraftContent(file.id, version.id, "draft on one");
      const { version: saved } = yield* files.writeAt("essay.md", "two, from another tab");
      const promoted = yield* files.promoteDraft(file.id);
      assertEquals(promoted, { version: saved, promoted: false });
      assertEquals((yield* files.read(file.id)).content, "two, from another tab");
    }),
  );

  it.effect("Files -- writeAt creates a file, then saves versions of it", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const first = yield* files.writeAt("essay.md", "one");
      yield* files.writeDraftContent(first.file.id, first.version.id, "a draft");
      const second = yield* files.writeAt("essay.md", "two");
      assertEquals([first.created, second.created], [true, false]);
      assertEquals(second.file.id, first.file.id);
      assertEquals([first.version.seq, second.version.seq], [1, 2]);
      assertEquals(yield* files.readDraft(first.file.id), Option.none());
    }),
  );

  it.effect("Files -- concurrent writeAt to a new path lands on a single file", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const results = yield* Effect.all(
        ["a", "b", "c"].map((content) => files.writeAt("essay.md", content)),
        { concurrency: "unbounded" },
      );
      assertEquals(new Set(results.map((result) => result.file.id)).size, 1);
      assertEquals(results.filter((result) => result.created).length, 1);
      assertEquals(
        results.map((result) => result.version.seq).toSorted((a, b) => a - b),
        [1, 2, 3],
      );
    }),
  );

  it.effect("Files -- promoting clears the draft", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version } = yield* files.createAt("essay.md", "one");
      yield* files.writeDraftContent(file.id, version.id, "two");
      const promoted = yield* files.promoteDraft(file.id);
      assertEquals(promoted.promoted, true);
      assertEquals(yield* files.readDraft(file.id), Option.none());
    }),
  );

  it.effect("Files -- a draft edited from an older version is refused", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      const { file, version: first } = yield* files.createAt("essay.md", "one");
      const { version: second } = yield* files.writeAt("essay.md", "two, from another tab");
      assertInstanceOf(
        yield* failure(files.writeDraftContent(file.id, first.id, "edited from one")),
        DraftStaleError,
      );
      assertEquals(yield* files.readDraft(file.id), Option.none());
      const saved = yield* files.writeDraftContent(file.id, second.id, "edited from two");
      assertEquals(saved.content, "edited from two");
    }),
  );

  it.effect("Files -- a draft of a missing file is refused as missing", () =>
    Effect.gen(function* () {
      const files = yield* Files;
      assertInstanceOf(
        yield* failure(files.writeDraftContent("nope", "nope", "x")),
        FileMissingError,
      );
      const { file, version } = yield* files.createAt("essay.md", "one");
      assertInstanceOf(
        yield* inOtherWorkspace(failure(files.writeDraftContent(file.id, version.id, "x"))),
        FileMissingError,
      );
    }),
  );
});
